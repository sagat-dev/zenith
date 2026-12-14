// Registro simples em %APPDATA%\Zenith\zenith.log, para entender fechamentos e erros que acontecem na máquina dele.
// Nunca registrar tokens, chaves nem códigos de login (as URLs entram sem a query).
import { app } from 'electron'
import { appendFileSync, renameSync, statSync } from 'fs'
import { join } from 'path'

let arquivo: string | null = null
function caminho(): string {
  if (!arquivo) arquivo = join(app.getPath('userData'), 'zenith.log')
  return arquivo
}

export function registrar(...partes: unknown[]): void {
  try {
    const f = caminho()
    try {
      if (statSync(f).size > 1_000_000) renameSync(f, f + '.1')
    } catch {
      /* ainda não existe */
    }
    const txt = partes.map((p) => (p instanceof Error ? `${p.message}\n${p.stack}` : typeof p === 'string' ? p : JSON.stringify(p))).join(' ')
    appendFileSync(f, `${new Date().toISOString()} ${txt}\n`)
  } catch {
    /* log nunca derruba o app */
  }
}

/** URL sem query nem fragmento (onde ficam os códigos de login). */
export const semQuery = (url: string): string => {
  try {
    const u = new URL(url)
    return u.origin + u.pathname + (u.search ? ' ?' + [...u.searchParams.keys()].join(',') : '')
  } catch {
    return '(url inválida)'
  }
}

export function vigiarErros(): void {
  process.on('uncaughtException', (e) => registrar('ERRO não tratado:', e))
  process.on('unhandledRejection', (e) => registrar('PROMESSA rejeitada sem tratamento:', e as Error))
  app.on('render-process-gone', (_e, _w, d) => registrar('renderer caiu:', d))
  app.on('child-process-gone', (_e, d) => registrar('processo filho caiu:', d))
  app.on('before-quit', () => registrar('saindo (before-quit)'))
  app.on('window-all-closed', () => registrar('todas as janelas fechadas'))
  registrar(`--- Zenith iniciado (${process.argv.slice(1).join(' ')})`)
}
