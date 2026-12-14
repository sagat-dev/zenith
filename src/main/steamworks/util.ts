// Funções puras do módulo steamworks (sem Electron, sem Steam): achar a DLL, montar argumentos, ler a saída.
import { readdir, stat } from 'fs/promises'
import { join } from 'path'

export interface ResultadoSteamworks {
  ok: boolean
  jaTinha: string[]
  marcadas: string[]
  naoExistem: string[]
  erro?: string
}

export const NOME_DLL = 'steam_api64.dll'

/** Procura steam_api64.dll em <biblioteca>\steamapps\common\<jogo>\ até `profundidade` níveis abaixo de cada jogo. Devolve todas. */
export async function acharDlls(bibliotecas: string[], profundidade = 4): Promise<{ caminho: string; mtime: number }[]> {
  const achadas: { caminho: string; mtime: number }[] = []
  async function descer(pasta: string, nivel: number): Promise<void> {
    let itens: import('fs').Dirent[]
    try {
      itens = await readdir(pasta, { withFileTypes: true })
    } catch {
      return
    }
    for (const it of itens) {
      const cam = join(pasta, it.name)
      if (it.isFile() && it.name.toLowerCase() === NOME_DLL) {
        try {
          achadas.push({ caminho: cam, mtime: (await stat(cam)).mtimeMs })
        } catch {
          /* some */
        }
      } else if (it.isDirectory() && nivel < profundidade) {
        await descer(cam, nivel + 1)
      }
    }
  }
  for (const lib of bibliotecas) {
    let jogos: string[] = []
    try {
      jogos = await readdir(join(lib, 'steamapps', 'common'))
    } catch {
      continue
    }
    for (const j of jogos) await descer(join(lib, 'steamapps', 'common', j), 0)
  }
  return achadas
}

/** A mais nova pelo tamanho/data: maior mtime vence. */
export function maisNova(dlls: { caminho: string; mtime: number }[]): string | null {
  if (!dlls.length) return null
  return [...dlls].sort((a, b) => b.mtime - a.mtime)[0].caminho
}

/** Argumentos do helper. Nomes de conquista vão em JSON base64 para não quebrar com aspas/espaços. */
export function montarArgs(scriptHelper: string, dll: string, appId: number, apiNames: string[], soLer: boolean): string[] {
  const args = [scriptHelper, '--dll', dll, '--appid', String(appId), '--nomes', Buffer.from(JSON.stringify(apiNames), 'utf8').toString('base64')]
  if (soLer) args.push('--ler')
  return args
}

export function decodificarNomes(b64: string): string[] {
  const v = JSON.parse(Buffer.from(b64, 'base64').toString('utf8'))
  if (!Array.isArray(v)) throw new Error('lista de nomes inválida')
  return v.map(String)
}

/** Pega a última linha do stdout que seja um JSON com `ok` booleano. */
export function lerSaida(stdout: string): ResultadoSteamworks | null {
  const linhas = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
  for (let i = linhas.length - 1; i >= 0; i--) {
    try {
      const v = JSON.parse(linhas[i])
      if (v && typeof v === 'object' && typeof v.ok === 'boolean') {
        return {
          ok: v.ok,
          jaTinha: Array.isArray(v.jaTinha) ? v.jaTinha.map(String) : [],
          marcadas: Array.isArray(v.marcadas) ? v.marcadas.map(String) : [],
          naoExistem: Array.isArray(v.naoExistem) ? v.naoExistem.map(String) : [],
          ...(v.erro ? { erro: String(v.erro) } : {})
        }
      }
    } catch {
      /* não é JSON */
    }
  }
  return null
}
