// Utilitários de leitura do sistema para os detectores. Tudo só leitura.
import { execFile } from 'child_process'
import { promisify } from 'util'
import { access, readFile } from 'fs/promises'
import type { ComoLancar } from './tipos'

const exec = promisify(execFile)

/** Tempo máximo de qualquer comando externo dos detectores (powershell, reg). */
export const TIMEOUT_CMD_MS = 20_000
const OPCOES_CMD = { windowsHide: true, maxBuffer: 64 * 1024 * 1024, encoding: 'utf8' as const, timeout: TIMEOUT_CMD_MS, killSignal: 'SIGKILL' as const }

/** A fonte (PowerShell/registro) falhou de verdade: o detector não pode concluir "nenhum jogo instalado". */
export class ErroFonte extends Error {
  constructor(mensagem: string) {
    super(mensagem)
    this.name = 'ErroFonte'
  }
}

/** Falha do processo em si (timeout, não achou o programa, saída grande demais), e não "chave inexistente". */
export function falhaDeProcesso(e: unknown): boolean {
  const x = e as { killed?: boolean; code?: unknown; signal?: unknown } | null
  return !!x && (x.killed === true || !!x.signal || x.code === 'ENOENT' || x.code === 'ETIMEDOUT' || x.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER')
}

export type ValoresRegistro = Record<string, string>
/** chave completa → valores (nome em minúsculas → texto) */
export type ArvoreRegistro = Map<string, ValoresRegistro>

const TTL_UNINSTALL_MS = 5 * 60_000
const cacheUninstall = new Map<string, { em: number; p: Promise<ArvoreRegistro> }>()
/** Só para testes. */
export function __limparCacheRegistro(): void {
  cacheUninstall.clear()
}

/**
 * Lê uma chave do registro (com /s = subchaves) via `reg query`. Devolve mapa vazio se não existir.
 * A árvore de desinstalação (enorme e lida por vários detectores) fica em cache por 5 min, com a leitura em andamento compartilhada.
 * Ex.: lerRegistro('HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', true)
 */
export function lerRegistro(chave: string, recursivo = false): Promise<ArvoreRegistro> {
  if (!recursivo || !/\\Uninstall/i.test(chave)) return lerRegistroSemCache(chave, recursivo)
  const c = cacheUninstall.get(chave)
  if (c && Date.now() - c.em < TTL_UNINSTALL_MS) return c.p
  const p = lerRegistroSemCache(chave, recursivo)
  cacheUninstall.set(chave, { em: Date.now(), p })
  p.catch(() => cacheUninstall.delete(chave)) // falha não fica em cache
  return p
}

async function lerRegistroSemCache(chave: string, recursivo: boolean): Promise<ArvoreRegistro> {
  const arvore: ArvoreRegistro = new Map()
  try {
    const args = ['query', chave]
    if (recursivo) args.push('/s')
    const { stdout } = await exec('reg', args, OPCOES_CMD)
    let atual: ValoresRegistro | null = null
    for (const linha of stdout.split(/\r?\n/)) {
      if (/^HKEY_/i.test(linha)) {
        atual = {}
        arvore.set(linha.trim(), atual)
        continue
      }
      const m = /^\s{4}(.+?)\s{4}(REG_\w+)\s{4}(.*)$/.exec(linha) ?? /^\s{4}(.+?)\s{4}(REG_\w+)$/.exec(linha)
      if (m && atual) atual[m[1].toLowerCase()] = m[3] ?? ''
    }
  } catch (e) {
    // `reg query` sai com código 1 quando a chave não existe (normal). Timeout/falha de execução, não.
    if (falhaDeProcesso(e)) throw new ErroFonte(`registro (${chave}): ${(e as Error).message}`)
  }
  return arvore
}


/** Roda um comando PowerShell só-leitura e devolve o JSON (ConvertTo-Json) já parseado. Lança ErroFonte se falhar (timeout 20 s). */
export async function powershellJson<T = unknown>(comando: string): Promise<T[]> {
  try {
    const { stdout } = await exec(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; ${comando} | ConvertTo-Json -Depth 4 -Compress`],
      OPCOES_CMD
    )
    const t = stdout.trim()
    if (!t) return []
    const v = JSON.parse(t)
    return Array.isArray(v) ? v : [v]
  } catch (e) {
    throw new ErroFonte(`powershell: ${(e as Error).message}`)
  }
}

export async function existe(caminho: string): Promise<boolean> {
  try {
    await access(caminho)
    return true
  } catch {
    return false
  }
}

export async function lerTexto(caminho: string): Promise<string | null> {
  try {
    return await readFile(caminho, 'utf8')
  } catch {
    return null
  }
}

/** UninstallString/uninstallcommand do registro → `desinstalar` do jogo (undefined se vazio). */
export function desinstalarPorLinha(linha: string | undefined | null): ComoLancar | undefined {
  const l = (linha ?? '').trim()
  return l ? { tipo: 'cmd', linha: l } : undefined
}

/** Caminho normalizado para comparar pastas (minúsculas, barras do Windows, sem barra final nem aspas). */
export function pastaNormalizada(p: string | undefined | null): string {
  return (p ?? '').replace(/^"|"$/g, '').replace(/\//g, '\\').replace(/\\+$/, '').toLowerCase()
}

/** Entrada de Uninstall cuja InstallLocation é a pasta do jogo → UninstallString dela. Árvore já no formato de `lerRegistro`. */
export function desinstalarPelaPasta(arvores: ArvoreRegistro[], pasta: string | undefined): ComoLancar | undefined {
  const alvo = pastaNormalizada(pasta)
  if (!alvo) return undefined
  for (const arvore of arvores) {
    for (const v of arvore.values()) {
      if (pastaNormalizada(v['installlocation']) === alvo && v['uninstallstring']) return desinstalarPorLinha(v['uninstallstring'])
    }
  }
  return undefined
}

export const CHAVES_UNINSTALL = [
  'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
]
