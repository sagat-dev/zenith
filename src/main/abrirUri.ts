// Abre um link (http, msxbox://, steam://, goggalaxy://...) de forma robusta no Windows.
// Investigação (sem executar nada de verdade): para protocolos de app empacotado (UWP/MSIX, como o msxbox:// do app Xbox)
//  1. shell.openExternal(uri, { activate: true }) = ShellExecuteEx na URI inteira (aceita '?', '&', '^' sem escape). PRINCIPAL.
//     Rejeita a promessa se o ShellExecute falhar. O aviso "nenhum aplicativo suporta este tipo de link" é do próprio Windows
//     (protocolo sem handler registrado) e NÃO vira erro: não dá para detectar daqui.
//  2. rundll32 url.dll,FileProtocolHandler <uri> = também ShellExecute, mas por outro processo; com spawn sem shell, os
//     argumentos não passam pelo cmd (então & e ^ são seguros). FALLBACK 1.
//  3. PowerShell Start-Process '<uri>' (aspas simples; ' é recusado) = FALLBACK 2.
//  `cmd /c start "" "<uri>"` ficou de fora: o cmd interpreta & e ^ mesmo entre aspas em alguns casos. `explorer.exe <uri>`
//  funciona, mas abre uma janela do Explorer se falhar.
import { shell } from 'electron'
import { spawn } from 'child_process'
import { registrar } from './log'

const ESQUEMA = /^([a-z][a-z0-9+.-]*):/i

/** Esquemas que o Zenith realmente usa (lojas e navegador). Qualquer outro (file:, javascript:, ms-msdt:, search-ms:...) é recusado. */
export const ESQUEMAS_PERMITIDOS = new Set([
  'http', 'https', 'steam', 'com.epicgames.launcher', 'goggalaxy', 'msxbox', 'ms-windows-store', 'uplay', 'origin2', 'origin', 'link2ea'
])

/** Só esquemas da lista e caracteres seguros (sem aspas retas ou tipográficas, crase, controle, espaço, <>|) chegam ao sistema. */
export function uriSegura(uri: string): boolean {
  const esquema = ESQUEMA.exec(uri)?.[1]?.toLowerCase()
  // eslint-disable-next-line no-control-regex
  return !!esquema && ESQUEMAS_PERMITIDOS.has(esquema) && uri.length < 2000 && !/[\x00-\x20'"`<>|\u2018\u2019\u201A\u201B\u201C\u201D\u201E\u201F]/.test(uri)
}

function rodar(cmd: string, args: string[], env?: Record<string, string>): Promise<void> {
  return new Promise((ok, falha) => {
    const p = spawn(cmd, args, { stdio: 'ignore', windowsHide: true, ...(env ? { env: { ...process.env, ...env } } : {}) })
    const t = setTimeout(() => ok(), 5000) // ainda rodando depois de 5 s = deu certo
    p.once('error', (e) => {
      clearTimeout(t)
      falha(e)
    })
    p.once('close', (codigo) => {
      clearTimeout(t)
      if (codigo === 0 || codigo == null) ok()
      else falha(new Error(`${cmd} saiu com código ${codigo}`))
    })
  })
}

/** Tenta cada método em ordem; devolve o erro do último se todos falharem. */
export async function abrirUri(uri: string): Promise<void> {
  const esquema = ESQUEMA.exec(uri)?.[1]?.toLowerCase()
  if (!esquema || !uriSegura(uri)) throw new Error('Link inválido.')
  const curto = uri.length > 200 ? uri.slice(0, 200) + '…' : uri
  if (esquema === 'http' || esquema === 'https') {
    await shell.openExternal(uri)
    return
  }
  const metodos: [string, () => Promise<void>][] = [
    ['openExternal', () => shell.openExternal(uri, { activate: true })],
    ['rundll32', () => rodar('rundll32.exe', ['url.dll,FileProtocolHandler', uri])],
    // A URI vai por variável de ambiente: nunca é interpolada no texto do comando PowerShell.
    ['powershell', () => rodar('powershell.exe', ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-Command', 'Start-Process -FilePath $env:ZENITH_URI'], { ZENITH_URI: uri })]
  ]
  let ultimo: unknown
  for (const [nome, fn] of metodos) {
    try {
      await fn()
      registrar('abrirUri ok', nome, curto)
      return
    } catch (e) {
      ultimo = e
      registrar('abrirUri falhou', nome, curto, String((e as Error)?.message ?? e))
    }
  }
  throw ultimo instanceof Error ? ultimo : new Error(String(ultimo))
}
