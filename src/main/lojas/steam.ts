// Detector da Steam: lê libraryfolders.vdf e os appmanifest_*.acf. Só leitura.
import { readdir } from 'fs/promises'
import { join, normalize } from 'path'
import type { Detector, JogoDetectado } from './tipos'
import { idJogo } from './tipos'
import { existe, lerRegistro, lerTexto, ErroFonte } from './util'

/**
 * Parser de VDF/ACF em texto (KeyValues da Valve).
 * Chaves e valores entre aspas, blocos { }, escapes \\ \" \n \t. Comentários // fora de aspas são ignorados.
 */
export function parseVdf(texto: string): Record<string, any> {
  let i = 0
  const n = texto.length

  function pularEspacos(): void {
    for (;;) {
      while (i < n && /\s/.test(texto[i])) i++
      if (texto[i] === '/' && texto[i + 1] === '/') {
        while (i < n && texto[i] !== '\n') i++
        continue
      }
      break
    }
  }

  function lerString(): string {
    // texto[i] é a aspa de abertura
    i++
    let s = ''
    while (i < n && texto[i] !== '"') {
      if (texto[i] === '\\' && i + 1 < n) {
        const c = texto[i + 1]
        s += c === 'n' ? '\n' : c === 't' ? '\t' : c
        i += 2
      } else {
        s += texto[i++]
      }
    }
    i++ // aspa de fechamento
    return s
  }

  function lerBloco(): Record<string, any> {
    const obj: Record<string, any> = {}
    for (;;) {
      pularEspacos()
      if (i >= n) return obj
      if (texto[i] === '}') {
        i++
        return obj
      }
      if (texto[i] !== '"') {
        i++ // lixo inesperado: pula
        continue
      }
      const chave = lerString()
      pularEspacos()
      if (texto[i] === '{') {
        i++
        obj[chave] = lerBloco()
      } else if (texto[i] === '"') {
        obj[chave] = lerString()
      }
    }
  }

  return lerBloco()
}

const PASTA_PADRAO = 'C:\\Program Files (x86)\\Steam'

async function pastaSteam(): Promise<string | null> {
  const reg = await lerRegistro('HKCU\\Software\\Valve\\Steam')
  for (const valores of reg.values()) {
    const p = valores['steampath']
    if (p && (await existe(p))) return normalize(p)
  }
  return (await existe(PASTA_PADRAO)) ? PASTA_PADRAO : null
}

function ehFerramenta(appid: string, nome: string): boolean {
  if (appid === '228980') return true
  return /^(Steamworks|Proton|Steam Linux Runtime)/i.test(nome)
}

async function bibliotecas(steam: string): Promise<string[]> {
  const libs = new Set<string>([steam])
  const txt = await lerTexto(join(steam, 'steamapps', 'libraryfolders.vdf'))
  if (txt) {
    const vdf = parseVdf(txt)
    const raiz = vdf['libraryfolders'] ?? vdf['LibraryFolders'] ?? {}
    for (const v of Object.values(raiz)) {
      if (v && typeof v === 'object' && typeof (v as any).path === 'string') libs.add(normalize((v as any).path))
    }
  }
  return [...libs]
}

export const detectorSteam: Detector = {
  loja: 'steam',
  async detectar(): Promise<JogoDetectado[]> {
    try {
      const steam = await pastaSteam()
      if (!steam) return []
      const jogos = new Map<string, JogoDetectado>()
      for (const lib of await bibliotecas(steam)) {
        const dirApps = join(lib, 'steamapps')
        let arquivos: string[] = []
        try {
          arquivos = await readdir(dirApps)
        } catch {
          continue
        }
        for (const arq of arquivos) {
          if (!/^appmanifest_\d+\.acf$/i.test(arq)) continue
          const txt = await lerTexto(join(dirApps, arq))
          if (!txt) continue
          const estado = parseVdf(txt)['AppState']
          if (!estado || typeof estado !== 'object') continue
          const appid = String(estado.appid ?? '')
          const nome = String(estado.name ?? '').trim()
          if (!/^\d+$/.test(appid) || !nome || ehFerramenta(appid, nome)) continue
          const tamanho = Number(estado.SizeOnDisk)
          const ultima = Number(estado.LastPlayed)
          const jogo: JogoDetectado = {
            id: idJogo('steam', appid),
            loja: 'steam',
            idNaLoja: appid,
            nome,
            instalado: true,
            lancar: { tipo: 'uri', uri: `steam://rungameid/${appid}` },
            desinstalar: { tipo: 'uri', uri: `steam://uninstall/${appid}` },
            steamAppId: Number(appid)
          }
          if (estado.installdir) jogo.pasta = join(dirApps, 'common', String(estado.installdir))
          if (tamanho > 0) jogo.tamanho = tamanho
          if (ultima > 0) jogo.ultimaVez = ultima * 1000
          jogos.set(jogo.id, jogo)
        }
      }
      return [...jogos.values()]
    } catch (e) {
      if (e instanceof ErroFonte) throw e // fonte falhou: não é "nenhum jogo"
      return []
    }
  }
}

/** Conta Steam logada neste PC (usuário com MostRecent "1" em config\loginusers.vdf). Só leitura. */
export async function contaSteamLocal(): Promise<{ steamId64?: string; nomePerfil?: string }> {
  try {
    const steam = await pastaSteam()
    if (!steam) return {}
    const txt = await lerTexto(join(steam, 'config', 'loginusers.vdf'))
    if (!txt) return {}
    const usuarios = Object.entries<any>(parseVdf(txt)['users'] ?? {}).filter(([, d]) => d && typeof d === 'object')
    if (usuarios.length === 0) return {}
    const achar = (f: (id: string, d: any) => boolean) => usuarios.find(([id, d]) => f(id, d))
    // 1) conta ativa agora (registro, quando a Steam está aberta): SteamID64 = base + AccountID de 32 bits
    const ativa = (await lerRegistro('HKCU\\Software\\Valve\\Steam\\ActiveProcess')).values().next().value?.['activeuser']
    const idAtivo = ativa && parseInt(ativa, 16) ? (76561197960265728n + BigInt(parseInt(ativa, 16))).toString() : undefined
    // 2) MostRecent (versões antigas) 3) login automático 4) a de timestamp mais novo
    const escolhido =
      (idAtivo && achar((id) => id === idAtivo)) ||
      achar((_, d) => d.MostRecent === '1' || d.mostrecent === '1') ||
      achar((_, d) => d.AutoLogin === '1') ||
      [...usuarios].sort((a, b) => Number(b[1].timestamp ?? 0) - Number(a[1].timestamp ?? 0))[0]
    if (escolhido) return { steamId64: escolhido[0], nomePerfil: escolhido[1].PersonaName }
  } catch {
    /* sem conta */
  }
  return {}
}
