import { registrar } from './log'
// Abre jogos e pastas, instala e desinstala pela loja.
import { shell } from 'electron'
import { spawn, type ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { isAbsolute } from 'path'
import type { ComoLancar } from './lojas/tipos'
import { dadosJogo } from './biblioteca'
import { abrirUri } from './abrirUri'

// ---------------------------------------------------------------- UninstallString

export interface LinhaInterpretada {
  exe: string
  args: string[]
}

/** Separa argumentos de uma linha de comando do Windows (aspas duplas agrupam; as aspas saem). */
function dividirArgumentos(texto: string): string[] {
  const r: string[] = []
  let atual = ''
  let dentro = false
  let temAlgo = false
  for (const ch of texto) {
    if (ch === '"') {
      dentro = !dentro
      temAlgo = true
    } else if (/\s/.test(ch) && !dentro) {
      if (temAlgo) r.push(atual)
      atual = ''
      temAlgo = false
    } else {
      atual += ch
      temAlgo = true
    }
  }
  if (temAlgo) r.push(atual)
  return r
}

const ehMsiExec = (exe: string): boolean => /(^|[\\/])msiexec(\.exe)?$/i.test(exe)

/**
 * Interpreta uma UninstallString do registro SEM passar por shell: `"C:\x y\unins000.exe" /SILENT` ou `C:\x\unins000.exe /SILENT`
 * (sem aspas, o exe vai até o primeiro `.exe`). `MsiExec.exe /I{GUID}` vira `/X{GUID}` (o /I é o "instalar/reparar" do Programas e Recursos).
 * Variáveis %VAR% do exe são expandidas. Devolve null se não achar um .exe.
 */
export function interpretarLinhaDesinstalar(linha: string, env: NodeJS.ProcessEnv = process.env): LinhaInterpretada | null {
  const t = (linha ?? '').trim()
  if (!t) return null
  let exe: string
  let resto: string
  if (t.startsWith('"')) {
    const fim = t.indexOf('"', 1)
    if (fim < 2) return null
    exe = t.slice(1, fim)
    resto = t.slice(fim + 1)
  } else {
    const m = /^(.+?\.exe)(?=\s|$)(.*)$/i.exec(t)
    if (!m) return null
    exe = m[1]
    resto = m[2]
  }
  exe = exe.replace(/%([^%]+)%/g, (_m, nome: string) => env[nome] ?? env[nome.toUpperCase()] ?? `%${nome}%`).trim()
  if (!/\.exe$/i.test(exe)) return null
  let args = dividirArgumentos(resto)
  if (ehMsiExec(exe)) args = args.map((a) => a.replace(/^([/-])[Ii](?=\{|$)/, '$1X'))
  return { exe, args }
}

/** O exe precisa existir: caminho absoluto no disco, ou o MsiExec do sistema. */
export function exeDeDesinstalacaoValido(exe: string, existe: (p: string) => boolean = existsSync): boolean {
  if (isAbsolute(exe)) return existe(exe)
  return /^msiexec(\.exe)?$/i.test(exe)
}

/** PackageFamilyName: nome do pacote + "_" + 13 caracteres do id do publicador. */
export function pfnValido(pfn: string): boolean {
  return /^[A-Za-z0-9.\-]+_[a-z0-9]{13}$/.test(pfn)
}

// ---------------------------------------------------------------- executar

/** Sobe o processo e só resolve quando ele nasceu ('spawn') ou rejeita no 'error'. */
function aguardarSpawn(p: ChildProcess, oQue: string): Promise<void> {
  return new Promise<void>((ok, falha) => {
    p.once('error', (e: NodeJS.ErrnoException) => {
      const motivo = e.code === 'ENOENT' ? 'o programa não foi encontrado' : e.code === 'EACCES' || e.code === 'EPERM' ? 'o Windows negou a permissão' : e.message
      falha(Object.assign(new Error(`Não consegui abrir ${oQue}: ${motivo}.`), { code: e.code }))
    })
    p.once('spawn', () => {
      p.unref()
      ok()
    })
  })
}

const aspas = (a: string): string => (/[\s"]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a)

/**
 * Desinstaladores que exigem administrador falham no CreateProcess (erro 740 → 'UNKNOWN'/'EACCES').
 * Nesse caso o PowerShell abre pelo ShellExecute, que mostra o pedido do UAC. Exe e argumentos vão por variável de ambiente.
 */
async function abrirComUac(exe: string, args: string[]): Promise<void> {
  const p = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command',
      '$a = $env:ZENITH_ARGS; if ($a) { Start-Process -FilePath $env:ZENITH_EXE -ArgumentList $a } else { Start-Process -FilePath $env:ZENITH_EXE }'],
    { stdio: 'ignore', windowsHide: true, shell: false, env: { ...process.env, ZENITH_EXE: exe, ZENITH_ARGS: args.map(aspas).join(' ') } }
  )
  await aguardarSpawn(p, 'o desinstalador')
}

async function rodarDesinstalador(linha: string): Promise<void> {
  const i = interpretarLinhaDesinstalar(linha)
  if (!i) throw new Error('Não entendi o comando de desinstalação deste jogo.')
  if (!exeDeDesinstalacaoValido(i.exe)) throw new Error('O desinstalador deste jogo não está mais no disco.')
  registrar('desinstalar: abrindo', i.exe, i.args.join(' '))
  try {
    await aguardarSpawn(spawn(i.exe, i.args, { detached: true, windowsHide: false, shell: false, stdio: 'ignore' }), 'o desinstalador')
  } catch (e) {
    const code = (e as { code?: string }).code
    if (code !== 'UNKNOWN' && code !== 'EACCES' && code !== 'EPERM') throw e
    registrar('desinstalar: o Windows pediu elevação, abrindo pelo PowerShell')
    await abrirComUac(i.exe, i.args)
  }
}

async function removerAppx(pfn: string): Promise<void> {
  if (!pfnValido(pfn)) throw new Error('Identificador do pacote inválido.')
  const p = spawn(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', 'Get-AppxPackage | Where-Object PackageFamilyName -eq $env:ZENITH_PFN | Remove-AppxPackage'],
    { stdio: 'ignore', windowsHide: true, shell: false, env: { ...process.env, ZENITH_PFN: pfn } }
  )
  p.once('close', (codigo) => registrar('desinstalar: Remove-AppxPackage terminou, código', codigo))
  await aguardarSpawn(p, 'o PowerShell')
}

/** Único ponto que executa um `ComoLancar` (lançar, instalar, desinstalar). Rejeita com mensagem amigável. */
export async function executarComo(c: ComoLancar): Promise<void> {
  switch (c.tipo) {
    case 'uri':
      return abrirUri(c.uri)
    case 'aumid':
      return aguardarSpawn(spawn('explorer.exe', [`shell:AppsFolder\\${c.aumid}`], { detached: true, stdio: 'ignore' }), 'o jogo')
    case 'exe':
      return aguardarSpawn(spawn(c.caminho, c.args ?? [], { cwd: c.pasta, detached: true, stdio: 'ignore' }), 'o programa')
    case 'cmd':
      return rodarDesinstalador(c.linha)
    case 'appx':
      return removerAppx(c.pfn)
    default:
      throw new Error('Tipo de comando desconhecido.')
  }
}

// ---------------------------------------------------------------- jogos

export async function lancarJogo(id: string): Promise<{ ok: boolean; erro?: string }> {
  const j = dadosJogo(id)
  if (!j) return { ok: false, erro: 'Jogo não encontrado.' }
  const l = j.lancar as ComoLancar | undefined
  try {
    if (!l) {
      if (!j.exe) return { ok: false, erro: 'Não sei como abrir este jogo ainda.' }
      registrar('lançar exe', j.exe)
      await executarComo({ tipo: 'exe', caminho: j.exe, pasta: j.pasta })
    } else {
      await executarComo(l)
    }
    return { ok: true }
  } catch (e) {
    return { ok: false, erro: String((e as Error).message ?? e) }
  }
}

/** Pede à loja do jogo para instalar (abre a janela de instalação da própria loja). */
export async function instalarJogo(id: string): Promise<{ ok: boolean; erro?: string }> {
  const j = dadosJogo(id)
  const l = j?.instalar as ComoLancar | undefined
  if (!l) return { ok: false, erro: 'Esta loja ainda não sabe instalar pelo Zenith.' }
  try {
    await executarComo(l)
    return { ok: true }
  } catch (e) {
    return { ok: false, erro: String((e as Error).message ?? e) }
  }
}

export interface DepsDesinstalar {
  /** jogos com sessão aberta agora (vigia) */
  sessoes: () => { jogoId: string }[]
  /** relê as lojas (a interface passa a mostrar o jogo como não instalado) */
  atualizar: () => unknown
  /** troque nos testes; o padrão executa de verdade */
  executor?: (c: ComoLancar) => Promise<void>
  /** troque nos testes; o padrão é setTimeout */
  agendar?: (fn: () => void, ms: number) => void
}

/** Quando reler as lojas depois de abrir o desinstalador (a confirmação e a remoção levam tempo). */
export const RELER_DEPOIS_MS = [15_000, 120_000]

/** Abre o desinstalador do jogo (da loja ou do próprio jogo). Recusa jogo sem `desinstalar`, não instalado ou em sessão. */
export async function desinstalarJogo(id: string, deps: DepsDesinstalar): Promise<{ ok: boolean; erro?: string }> {
  const j = dadosJogo(id)
  if (!j) return { ok: false, erro: 'Jogo não encontrado.' }
  const d = j.desinstalar as ComoLancar | undefined
  if (!d) return { ok: false, erro: 'O Zenith ainda não sabe desinstalar este jogo.' }
  if (!j.instalado) return { ok: false, erro: 'Este jogo já não está instalado.' }
  if (deps.sessoes().some((s) => s.jogoId === id)) return { ok: false, erro: 'Feche o jogo antes de desinstalar.' }
  try {
    await (deps.executor ?? executarComo)(d)
  } catch (e) {
    const erro = String((e as Error).message ?? e)
    registrar('desinstalar falhou', id, d.tipo, erro)
    return { ok: false, erro }
  }
  registrar('desinstalar: pedido enviado', id, d.tipo)
  const agendar = deps.agendar ?? ((fn, ms) => void setTimeout(fn, ms).unref?.())
  for (const ms of RELER_DEPOIS_MS) agendar(() => void deps.atualizar(), ms)
  return { ok: true }
}

export async function abrirPasta(id: string): Promise<boolean> {
  const j = dadosJogo(id)
  if (!j?.pasta) return false
  return (await shell.openPath(j.pasta)) === ''
}
