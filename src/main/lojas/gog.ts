// Detector da GOG: lê o registro (GOG.com\Games) e os goggame-<id>.info. Só leitura.
import { join } from 'path'
import type { ComoLancar, Detector, JogoDetectado } from './tipos'
import { idJogo } from './tipos'
import { desinstalarPorLinha, existe, lerRegistro, lerTexto, type ValoresRegistro, ErroFonte } from './util'

const RAIZES = ['HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\Games', 'HKLM\\SOFTWARE\\GOG.com\\Games']
const CHAVE_GALAXY = 'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\GalaxyClient\\paths'

async function clienteGalaxy(): Promise<string | null> {
  const reg = await lerRegistro(CHAVE_GALAXY)
  for (const v of reg.values()) {
    if (v['client']) {
      const exe = join(v['client'], 'GalaxyClient.exe')
      if (await existe(exe)) return exe
    }
  }
  return null
}

/** Monta o jogo a partir dos valores do registro (e do .info, se existir). Exportado para teste. */
export async function jogoGogDeRegistro(v: ValoresRegistro, galaxy: string | null): Promise<JogoDetectado | null> {
  const id = (v['gameid'] ?? '').trim()
  if (!id) return null
  const pasta = (v['path'] ?? '').trim()
  let nome = (v['gamename'] ?? '').trim()
  let exe = (v['exe'] ?? '').trim()

  if (pasta) {
    const txt = await lerTexto(join(pasta, `goggame-${id}.info`))
    if (txt) {
      try {
        const info = JSON.parse(txt)
        if (info?.name) nome = String(info.name).trim()
        const tarefas: any[] = Array.isArray(info?.playTasks) ? info.playTasks : []
        const prim = tarefas.find((t) => t?.isPrimary && t?.path)
        if (prim) exe = join(pasta, String(prim.path))
      } catch {
        /* info inválido */
      }
    }
  }
  if (!nome) return null

  const jogo: JogoDetectado = { id: idJogo('gog', id), loja: 'gog', idNaLoja: id, nome, instalado: true }
  if (pasta) jogo.pasta = pasta
  if (exe) jogo.exe = exe
  let lancar: ComoLancar | undefined
  if (galaxy) {
    lancar = { tipo: 'exe', caminho: galaxy, args: ['/command=runGame', `/gameId=${id}`, ...(pasta ? [`/path=${pasta}`] : [])] }
  } else if (exe) {
    lancar = { tipo: 'exe', caminho: exe, pasta: (v['workingdir'] ?? '').trim() || pasta || undefined }
  }
  if (lancar) jogo.lancar = lancar
  const desinstalar = desinstalarPorLinha(v['uninstallcommand'])
  if (desinstalar) jogo.desinstalar = desinstalar
  return jogo
}

export const detectorGog: Detector = {
  loja: 'gog',
  async detectar(): Promise<JogoDetectado[]> {
    try {
      const galaxy = await clienteGalaxy()
      const jogos = new Map<string, JogoDetectado>()
      for (const raiz of RAIZES) {
        const arvore = await lerRegistro(raiz, true)
        for (const valores of arvore.values()) {
          const j = await jogoGogDeRegistro(valores, galaxy)
          if (j && !jogos.has(j.id)) jogos.set(j.id, j)
        }
      }
      return [...jogos.values()]
    } catch (e) {
      if (e instanceof ErroFonte) throw e // fonte falhou: não é "nenhum jogo"
      return []
    }
  }
}
