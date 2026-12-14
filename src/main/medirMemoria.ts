// Modo --medir-memoria: mede a RAM do Zenith (processos do Electron + filhos como PowerShell/ffmpeg),
// primeiro com a janela principal carregada (oculta) e depois de "esconder na bandeja".
// Escreve <pastaAutoteste>/memoria.txt. Usa só janelas ocultas.
import { app } from 'electron'
import { spawnSync } from 'child_process'
import { mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { pastaAutoteste } from './autoteste'

const mb = (kb: number): string => (kb / 1024).toFixed(1).padStart(7)
const esperar = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Linha { tipo: string; pid: number; ws: number; priv: number; extra?: string } // KB

function processosFilhos(): Linha[] {
  const filtro = `ParentProcessId=${process.pid}`
  const ps = `Get-CimInstance Win32_Process -Filter '${filtro}' | ForEach-Object { "$($_.ProcessId)|$($_.Name)|$($_.WorkingSetSize)|$($_.PrivatePageCount)" }`
  const r = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { encoding: 'utf8', windowsHide: true })
  const conhecidos = new Set(app.getAppMetrics().map((m) => m.pid))
  const out: Linha[] = []
  for (const l of (r.stdout || '').split(/\r?\n/)) {
    const [pid, nome, ws, priv] = l.split('|')
    if (!pid || conhecidos.has(Number(pid))) continue
    // o próprio PowerShell da medição (e o conhost dele) não contam
    if (Number(pid) === r.pid || /^conhost\.exe$/i.test(nome)) continue
    out.push({ tipo: `filho:${nome}`, pid: Number(pid), ws: Number(ws) / 1024, priv: Number(priv) / 1024 })
  }
  return out
}

function medir(titulo: string): string {
  const linhas: Linha[] = app.getAppMetrics().map((m) => ({
    tipo: m.type + (m.name ? `(${m.name})` : ''),
    pid: m.pid,
    ws: m.memory.workingSetSize,
    priv: m.memory.privateBytes ?? 0
  }))
  const filhos = processosFilhos()
  const todos = [...linhas, ...filhos]
  const porTipo = new Map<string, { n: number; ws: number; priv: number }>()
  for (const l of todos) {
    const t = porTipo.get(l.tipo) ?? { n: 0, ws: 0, priv: 0 }
    t.n++; t.ws += l.ws; t.priv += l.priv
    porTipo.set(l.tipo, t)
  }
  const soma = todos.reduce((a, l) => ({ ws: a.ws + l.ws, priv: a.priv + l.priv }), { ws: 0, priv: 0 })
  const txt = [
    `== ${titulo} ==`,
    `TOTAL: workingSet ${mb(soma.ws)} MB | privado ${mb(soma.priv)} MB | ${todos.length} processos`,
    ...[...porTipo].map(([t, v]) => `  ${t.padEnd(28)} x${v.n}  ws ${mb(v.ws)} MB  priv ${mb(v.priv)} MB`),
    ...todos.map((l) => `    pid ${String(l.pid).padEnd(7)} ${l.tipo.padEnd(28)} ws ${mb(l.ws)}  priv ${mb(l.priv)}`),
    ''
  ].join('\n')
  return txt
}

export async function executarMedicao(esconder: () => void | Promise<void>): Promise<void> {
  const pasta = pastaAutoteste()
  mkdirSync(pasta, { recursive: true })
  await esperar(15_000)
  const a = medir('COM A JANELA (carregada, oculta), 15 s depois de abrir')
  await esconder()
  await esperar(10_000)
  const b = medir('ESCONDIDO NA BANDEJA, 10 s depois')
  writeFileSync(join(pasta, 'memoria.txt'), a + '\n' + b)
  console.log(a + '\n' + b)
}
