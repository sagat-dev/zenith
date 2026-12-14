// Vigia de processos: descobre qual jogo está aberto (pelo caminho do executável estar dentro da pasta do jogo)
// e registra as sessões. Lista os processos a cada 5 s por chamadas nativas (koffi, `processos.ts`), sem processo extra;
// se o koffi não carregar, cai para UM PowerShell persistente.
import { spawn, type ChildProcessWithoutNullStreams } from 'child_process'
import { sep } from 'path'
import { consultar, executar, executarSemSalvar, inserirRetornandoId, salvarJa } from './banco'
import { devoSalvarSessao, houveLacuna } from './vigiaLogica'
import type { SessaoAtiva } from '../compartilhado/tipos'
import { criarListadorNativo } from './processos'

const INTERVALO_S = 5
const MINIMO_MS = 60_000 // sessões com menos de 1 min são descartadas

interface Ativa extends SessaoAtiva { sessaoId: number }

let ps: ChildProcessWithoutNullStreams | null = null
let relogio: ReturnType<typeof setInterval> | null = null
let ativas = new Map<string, Ativa>()
let ultimaBatida: number | null = null
let ultimoSalvar = 0
let pastas: { id: string; nome: string; pasta: string }[] = []
let aoMudar: (s: SessaoAtiva[]) => void = () => {}
const ouvintes = new Set<(s: SessaoAtiva[]) => void>()

/** Escuta mudanças nas sessões ativas (jogo abriu/fechou). Devolve a função que cancela. */
export function aoSessoesMudarem(cb: (s: SessaoAtiva[]) => void): () => void {
  ouvintes.add(cb)
  return () => ouvintes.delete(cb)
}

/** Pastas muito genéricas fariam qualquer programa contar como jogo. */
function pastaValida(p: string): boolean {
  const partes = p.split(/[\\/]+/).filter(Boolean)
  if (partes.length < 3) return false
  const baixa = p.toLowerCase()
  return !['\\windows\\', '\\program files\\common files'].some((x) => baixa.includes(x))
}

export function recarregarPastas(): void {
  pastas = consultar<{ id: string; nome: string; pasta: string }>('SELECT id, nome, pasta FROM jogos WHERE instalado = 1 AND pasta IS NOT NULL AND oculto = 0')
    .filter((j) => pastaValida(j.pasta))
    .map((j) => ({ ...j, pasta: j.pasta.toLowerCase().replace(/[\\/]+$/, '') + sep }))
    // pastas mais longas primeiro: a mais específica ganha
    .sort((a, b) => b.pasta.length - a.pasta.length)
}

/** Fecha a sessão `a` no instante `fim`; descarta se foi curta demais. */
function fecharSessao(id: string, a: Ativa, fim: number): void {
  executar('UPDATE sessoes SET fim = ? WHERE id = ?', [fim, a.sessaoId])
  if (fim - a.inicio < MINIMO_MS) executar('DELETE FROM sessoes WHERE id = ?', [a.sessaoId])
  else executar("UPDATE jogos SET status = 'jogando' WHERE id = ? AND status = 'backlog'", [id])
}

function processarLista(caminhos: string[]): void {
  const agora = Date.now()
  const abertos = new Map<string, { nome: string }>()
  for (const c of caminhos) {
    const baixo = c.toLowerCase()
    const j = pastas.find((p) => baixo.startsWith(p.pasta))
    if (j) abertos.set(j.id, { nome: j.nome })
  }
  let mudou = false
  // PC suspenso (ou o app ficou parado): fecha as sessões na última batida e deixa o jogo que continua aberto começar outra,
  // senão o tempo do sono entraria como tempo de jogo.
  if (houveLacuna(ultimaBatida, agora, INTERVALO_S * 1000)) {
    for (const [id, a] of ativas) {
      fecharSessao(id, a, ultimaBatida!)
      ativas.delete(id)
      mudou = true
    }
  }
  ultimaBatida = agora
  for (const [id, info] of abertos) {
    const a = ativas.get(id)
    if (a) {
      executarSemSalvar('UPDATE sessoes SET fim = ? WHERE id = ?', [agora, a.sessaoId]) // batimento: só em memória
    } else {
      const sessaoId = inserirRetornandoId('INSERT INTO sessoes (jogo_id, inicio, fim) VALUES (?, ?, ?) RETURNING id', [id, agora, agora])
      ativas.set(id, { jogoId: id, nome: info.nome, inicio: agora, sessaoId })
      if (ativas.size === 1) ultimoSalvar = agora // a criação já agenda o salvamento
      mudou = true
    }
  }
  for (const [id, a] of ativas) {
    if (abertos.has(id)) continue
    fecharSessao(id, a, agora)
    ativas.delete(id)
    mudou = true
  }
  // Grava em disco a cada 60 s enquanto há sessão (e na mudança de sessão, que já agenda o salvamento): no pior caso perde 1 min.
  if (ativas.size > 0 && devoSalvarSessao(ultimoSalvar, agora)) {
    salvarJa()
    ultimoSalvar = agora
  }
  if (mudou) {
    aoMudar(sessoesAtivas())
    for (const f of ouvintes) f(sessoesAtivas())
  }
}

/** O executável está dentro da pasta de um jogo aberto agora? (HUD de FPS só aparece sobre o jogo) */
export function caminhoEhDeJogoAberto(caminho: string | null): boolean {
  if (!caminho || ativas.size === 0) return false
  const baixo = caminho.toLowerCase()
  return pastas.some((p) => ativas.has(p.id) && baixo.startsWith(p.pasta))
}

export function sessoesAtivas(): SessaoAtiva[] {
  return [...ativas.values()].map(({ jogoId, nome, inicio }) => ({ jogoId, nome, inicio }))
}

export function iniciarVigia(cb: (s: SessaoAtiva[]) => void): void {
  aoMudar = cb
  recarregarPastas()
  // Sessões que ficaram abertas (app fechado no meio): o "fim" já é a última batida, só limpar as curtas.
  executar('DELETE FROM sessoes WHERE fim - inicio < ?', [MINIMO_MS])
  const nativo = criarListadorNativo()
  if (nativo) {
    const passo = (): void => {
      try { processarLista(nativo.listar()) } catch (e) { console.warn('[vigia]', (e as Error).message) }
    }
    passo()
    relogio = setInterval(passo, INTERVALO_S * 1000)
    return
  }
  iniciarPowerShell()
}

function iniciarPowerShell(): void {
  const script = `[Console]::OutputEncoding=[Text.Encoding]::UTF8; while ($true) { foreach ($p in Get-Process) { if ($p.Path) { $p.Path } }; '@@FIM@@'; Start-Sleep -Seconds ${INTERVALO_S} }`
  ps = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], { windowsHide: true })
  let buffer = ''
  let lote: string[] = []
  ps.stdout.setEncoding('utf8')
  ps.stdout.on('data', (d: string) => {
    buffer += d
    let i: number
    while ((i = buffer.indexOf('\n')) >= 0) {
      const linha = buffer.slice(0, i).trim()
      buffer = buffer.slice(i + 1)
      if (linha === '@@FIM@@') {
        processarLista(lote)
        lote = []
      } else if (linha) lote.push(linha)
    }
  })
  ps.on('exit', () => {
    ps = null
  })
}

/** Só para testes. */
export const __processarLista = processarLista
export function __recarregarPastasTeste(lista: { id: string; nome: string; pasta: string }[]): void {
  pastas = lista
  ativas = new Map()
  ultimaBatida = null
  ultimoSalvar = 0
}

export function pararVigia(): void {
  if (relogio) clearInterval(relogio)
  relogio = null
  processarLista([]) // fecha as sessões abertas (o fechamento agenda o salvamento; o before-quit salva já)
  ultimaBatida = null
  ps?.kill()
  ps = null
}
