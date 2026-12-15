// Detector de jogos do EA app (e do antigo Origin). SÓ LEITURA.
// Cada jogo tem `<pasta>\__Installer\installerdata.xml`; as pastas vêm do registro e dos diretórios padrão.
import { readdir } from 'fs/promises'
import { join, normalize, basename, isAbsolute } from 'path'
import type { Detector, JogoDetectado } from './tipos'
import { idJogo } from './tipos'
import { CHAVES_UNINSTALL, desinstalarPelaPasta, existe, lerRegistro, lerTexto, ErroFonte } from './util'

export interface InstallerDataEa {
  titulo?: string
  contentIds: string[]
  /** executável do `<launcher><filePath>`, se for um caminho simples (sem referência a registro) */
  exe?: string
}

function decodificar(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .trim()
}

/** Lê o título (pt_BR → en_US → qualquer um), os contentIDs e o exe de um installerdata.xml. */
export function parseInstallerData(xmlBruto: string): InstallerDataEa {
  const xml = xmlBruto.replace(/<!--[\s\S]*?-->/g, '')

  const titulos = new Map<string, string>()
  const reTitulo = /<gameTitle\b([^>]*)>([\s\S]*?)<\/gameTitle>/gi
  let m: RegExpExecArray | null
  while ((m = reTitulo.exec(xml))) {
    const loc = /locale\s*=\s*"([^"]*)"/i.exec(m[1])?.[1]?.toLowerCase().replace('-', '_') ?? ''
    const t = decodificar(m[2])
    if (t && !titulos.has(loc)) titulos.set(loc, t)
  }
  const titulo = titulos.get('pt_br') ?? titulos.get('en_us') ?? titulos.values().next().value

  const contentIds: string[] = []
  const reId = /<contentID>([\s\S]*?)<\/contentID>/gi
  while ((m = reId.exec(xml))) {
    const id = decodificar(m[1])
    if (id && !contentIds.includes(id)) contentIds.push(id)
  }

  let exe: string | undefined
  const launcher = /<launcher\b[^>]*>([\s\S]*?)<\/launcher>/i.exec(xml)
  const fp = launcher ? /<filePath>([\s\S]*?)<\/filePath>/i.exec(launcher[1]) : null
  if (fp) {
    const caminho = decodificar(fp[1])
    if (caminho && !caminho.includes('[')) exe = caminho
  }
  return { titulo, contentIds, exe }
}

const LETRAS = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('')

function raizesPadrao(): string[] {
  const r: string[] = []
  for (const l of LETRAS) {
    for (const sub of ['Program Files\\EA Games', 'Program Files (x86)\\EA Games', 'Program Files (x86)\\Origin Games', 'EA Games', 'Origin Games', 'Program Files\\Electronic Arts']) {
      r.push(`${l}:\\${sub}`)
    }
  }
  return r
}

async function subpastas(dir: string): Promise<string[]> {
  try {
    const itens = await readdir(dir, { withFileTypes: true })
    return itens.filter((i) => i.isDirectory()).map((i) => join(dir, i.name))
  } catch {
    return []
  }
}

/** Pastas candidatas: valores "Install Dir" do registro (a própria pasta e suas filhas) + raízes padrão (filhas). */
async function pastasCandidatas(): Promise<string[]> {
  const set = new Map<string, string>()
  const add = (p: string): void => {
    const n = normalize(p.replace(/[\\/]+$/, ''))
    set.set(n.toLowerCase(), n)
  }

  const arvores = await Promise.all([
    lerRegistro('HKLM\\SOFTWARE\\WOW6432Node\\Electronic Arts', true),
    lerRegistro('HKLM\\SOFTWARE\\WOW6432Node\\EA Games', true),
    lerRegistro('HKLM\\SOFTWARE\\Electronic Arts', true),
    lerRegistro('HKLM\\SOFTWARE\\EA Games', true)
  ])
  const dirsRegistro: string[] = []
  for (const arvore of arvores) {
    for (const valores of arvore.values()) {
      for (const [nome, valor] of Object.entries(valores)) {
        if (/^(install ?dir|install ?location|install ?path)$/.test(nome) && valor && isAbsolute(valor)) dirsRegistro.push(valor)
      }
    }
  }
  for (const d of dirsRegistro) {
    add(d)
    for (const s of await subpastas(d)) add(s)
  }

  const raizes = await Promise.all(raizesPadrao().map(async (r) => ((await existe(r)) ? subpastas(r) : [])))
  for (const lista of raizes) for (const p of lista) add(p)
  return [...set.values()]
}

export const detectorEa: Detector = {
  loja: 'ea',
  async detectar(): Promise<JogoDetectado[]> {
    try {
      const jogos = new Map<string, JogoDetectado>()
      const uninstall = await Promise.all(CHAVES_UNINSTALL.map((c) => lerRegistro(c, true)))
      for (const pasta of await pastasCandidatas()) {
        try {
          const xml = await lerTexto(join(pasta, '__Installer', 'installerdata.xml'))
          if (!xml) continue
          const dados = parseInstallerData(xml)
          const idNaLoja = dados.contentIds[0] ?? basename(pasta)
          const nome = dados.titulo ?? basename(pasta)
          let exe: string | undefined
          if (dados.exe) {
            const cand = isAbsolute(dados.exe) ? dados.exe : join(pasta, dados.exe)
            if (await existe(cand)) exe = cand
          }
          let lancar: JogoDetectado['lancar']
          if (dados.contentIds[0]) lancar = { tipo: 'uri', uri: `origin2://game/launch?offerIds=${dados.contentIds[0]}` }
          else if (exe) lancar = { tipo: 'exe', caminho: exe, pasta }
          const id = idJogo('ea', idNaLoja)
          if (!jogos.has(id)) jogos.set(id, { id, loja: 'ea', idNaLoja, nome, instalado: true, pasta, exe, lancar, desinstalar: desinstalarPelaPasta(uninstall, pasta) })
        } catch {
          /* ignora a pasta com problema */
        }
      }
      return [...jogos.values()].sort((a, b) => a.nome.localeCompare(b.nome))
    } catch (e) {
      if (e instanceof ErroFonte) throw e // fonte falhou: não é "nenhum jogo"
      return []
    }
  }
}
