// Detector de jogos da Microsoft Store / app Xbox. SÓ LEITURA.
// Fontes: Get-AppxPackage (PowerShell) + varredura de <drive>:\XboxGames\*\Content\MicrosoftGame.config.
// Só entram pacotes que são JOGOS: InstallLocation numa pasta XboxGames ou com MicrosoftGame.config.
import { createHash } from 'crypto'
import { readdir, realpath } from 'fs/promises'
import { basename, dirname, join } from 'path'
import type { Detector, JogoDetectado } from './tipos'
import { idJogo } from './tipos'
import { existe, lerTexto, powershellJson, ErroFonte } from './util'

export interface ConfigXboxGame {
  /** Name do <Identity> */
  identidade?: string
  publisher?: string
  /** ShellVisuals DefaultDisplayName (null se for ms-resource) */
  nome?: string
  /** nome do executável principal (ExecutableList) */
  exe?: string
}

export interface ManifestoAppx {
  identidade?: string
  publisher?: string
  /** Id da primeira <Application> */
  appId?: string
  /** DisplayName (null se for ms-resource) */
  nome?: string
}

function semComentarios(xml: string): string {
  return xml.replace(/<!--[\s\S]*?-->/g, '')
}

function decodificar(s: string): string {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, '&')
}

/** Lê os atributos de uma tag (`Name="x" Id="y"`) em minúsculas → valor. */
function atributos(texto: string): Record<string, string> {
  const r: Record<string, string> = {}
  const re = /([\w:.-]+)\s*=\s*"([^"]*)"/g
  let m: RegExpExecArray | null
  while ((m = re.exec(texto))) r[m[1].toLowerCase()] = decodificar(m[2])
  return r
}

function primeiraTag(xml: string, tag: string): Record<string, string> | null {
  const m = new RegExp(`<${tag}(?=[\\s/>])([^>]*)>`, 'i').exec(xml)
  return m ? atributos(m[1]) : null
}

/** `ms-resource:...` não é um nome utilizável. */
export function ehMsResource(v: string | undefined | null): boolean {
  return !v || /^ms-resource:/i.test(v.trim())
}

export function parseMicrosoftGameConfig(xmlBruto: string): ConfigXboxGame {
  const xml = semComentarios(xmlBruto)
  const r: ConfigXboxGame = {}
  const id = primeiraTag(xml, 'Identity')
  if (id) {
    r.identidade = id['name']
    r.publisher = id['publisher']
  }
  const visual = primeiraTag(xml, 'ShellVisuals')
  if (visual && !ehMsResource(visual['defaultdisplayname'])) r.nome = visual['defaultdisplayname'].trim()

  const execs: Record<string, string>[] = []
  const re = /<Executable(?=[\s/>])([^>]*)>/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(xml))) execs.push(atributos(m[1]))
  const validos = execs.filter((e) => e['name'] && e['isdevonly']?.toLowerCase() !== 'true' && (!e['targetdevicefamily'] || /^(pc|desktop)$/i.test(e['targetdevicefamily'])))
  const escolhido = validos.find((e) => e['id']?.toLowerCase() === 'game') ?? validos[0] ?? execs.find((e) => e['name'])
  if (escolhido) r.exe = escolhido['name']
  return r
}

export function parseAppxManifest(xmlBruto: string): ManifestoAppx {
  const xml = semComentarios(xmlBruto)
  const r: ManifestoAppx = {}
  const id = primeiraTag(xml, 'Identity')
  if (id) {
    r.identidade = id['name']
    r.publisher = id['publisher']
  }
  const app = primeiraTag(xml, 'Application')
  if (app) r.appId = app['id']
  const visual = primeiraTag(xml, '(?:uap\\d*:)?VisualElements')
  if (visual && !ehMsResource(visual['displayname'])) r.nome = visual['displayname'].trim()
  else {
    const m = /<DisplayName>([^<]*)<\/DisplayName>/i.exec(xml)
    if (m && !ehMsResource(m[1])) r.nome = decodificar(m[1]).trim()
  }
  return r
}

const BASE32 = '0123456789abcdefghjkmnpqrstvwxyz'

/** PublisherId (13 caracteres) de um Publisher de pacote MSIX. Ex.: "CN=Microsoft Corporation, ..." → "8wekyb3d8bbwe". */
export function publisherId(publisher: string): string {
  const hash = createHash('sha256').update(Buffer.from(publisher, 'utf16le')).digest().subarray(0, 8)
  let bits = ''
  for (const b of hash) bits += b.toString(2).padStart(8, '0')
  bits = bits.padEnd(65, '0')
  let out = ''
  for (let i = 0; i < 65; i += 5) out += BASE32[parseInt(bits.slice(i, i + 5), 2)]
  return out
}

/** PackageFamilyName a partir do Name e do Publisher da identidade. */
export function familyName(identidade: string, publisher: string): string {
  return `${identidade}_${publisherId(publisher)}`
}

interface PacoteAppx {
  Name?: string
  PackageFamilyName?: string
  InstallLocation?: string
}

interface Candidato {
  identidade?: string
  pfn?: string
  /** pastas onde procurar config/manifesto, em ordem de preferência */
  pastas: string[]
  /** pasta Content dentro de XboxGames, se achada */
  conteudo?: string
  /** nome da pasta do jogo em XboxGames, se achada */
  nomePasta?: string
}

const ehXboxGames = (p: string): boolean => /[\\/]XboxGames[\\/]/i.test(p)

async function lerXml(pasta: string, nomes: string[]): Promise<string | null> {
  for (const n of nomes) {
    const t = await lerTexto(join(pasta, n))
    if (t) return t
  }
  return null
}

/** Pastas <drive>:\XboxGames\<Jogo>\Content que têm MicrosoftGame.config. */
async function varrerXboxGames(): Promise<{ conteudo: string; jogo: string }[]> {
  const letras = 'CDEFGHIJKLMNOPQRSTUVWXYZ'.split('')
  const achados: { conteudo: string; jogo: string }[] = []
  await Promise.all(
    letras.map(async (l) => {
      const raiz = `${l}:\\XboxGames`
      let nomes: string[]
      try {
        nomes = await readdir(raiz)
      } catch {
        return
      }
      for (const n of nomes) {
        const conteudo = join(raiz, n, 'Content')
        if (await existe(join(conteudo, 'MicrosoftGame.config'))) achados.push({ conteudo, jogo: n })
      }
    })
  )
  return achados
}

async function coletarCandidatos(): Promise<Candidato[]> {
  const [pacotes, varridos] = await Promise.all([
    powershellJson<PacoteAppx>(
      "Get-AppxPackage | Where-Object { -not $_.IsFramework -and -not $_.NonRemovable -and $_.SignatureKind -eq 'Store' } | Select-Object Name, PackageFamilyName, InstallLocation"
    ),
    varrerXboxGames()
  ])

  const porPfn = new Map<string, Candidato>()
  const lista: Candidato[] = []

  for (const p of pacotes) {
    if (!p.InstallLocation || !p.PackageFamilyName) continue
    const c: Candidato = { identidade: p.Name, pfn: p.PackageFamilyName, pastas: [p.InstallLocation] }
    if (ehXboxGames(p.InstallLocation)) {
      c.conteudo = p.InstallLocation
    } else {
      // WindowsApps costuma ser uma junção para XboxGames\<Jogo>\Content
      try {
        const real = await realpath(p.InstallLocation)
        if (ehXboxGames(real)) {
          c.conteudo = real
          c.pastas.push(real)
        }
      } catch {
        /* sem acesso */
      }
    }
    porPfn.set(p.PackageFamilyName.toLowerCase(), c)
    lista.push(c)
  }

  // jogos achados só pela varredura (ou para completar a pasta dos já achados)
  for (const v of varridos) {
    const config = await lerXml(v.conteudo, ['MicrosoftGame.config'])
    const manifesto = await lerXml(v.conteudo, ['AppxManifest.xml'])
    const cfg = config ? parseMicrosoftGameConfig(config) : {}
    const man = manifesto ? parseAppxManifest(manifesto) : {}
    const identidade = man.identidade ?? cfg.identidade
    const publisher = man.publisher ?? cfg.publisher
    const pfn = identidade && publisher ? familyName(identidade, publisher) : undefined
    const existente = pfn ? porPfn.get(pfn.toLowerCase()) : undefined
    if (existente) {
      existente.conteudo ??= v.conteudo
      existente.nomePasta = v.jogo
      if (!existente.pastas.includes(v.conteudo)) existente.pastas.push(v.conteudo)
      continue
    }
    // pode já estar na lista por identidade (caso o hash calculado não bata)
    const porIdentidade = lista.find((c) => c.identidade && c.identidade === identidade)
    if (porIdentidade) {
      porIdentidade.conteudo ??= v.conteudo
      porIdentidade.nomePasta = v.jogo
      if (!porIdentidade.pastas.includes(v.conteudo)) porIdentidade.pastas.push(v.conteudo)
      continue
    }
    lista.push({ identidade, pfn, pastas: [v.conteudo], conteudo: v.conteudo, nomePasta: v.jogo })
  }
  return lista
}

async function montarJogo(c: Candidato): Promise<JogoDetectado | null> {
  let config: string | null = null
  let manifesto: string | null = null
  let pastaConfig: string | undefined
  for (const p of c.pastas) {
    config ??= await lerXml(p, ['MicrosoftGame.config'])
    if (config && !pastaConfig) pastaConfig = p
    manifesto ??= await lerXml(p, ['AppxManifest.xml'])
  }
  // é jogo só se estiver numa pasta XboxGames ou tiver MicrosoftGame.config
  if (!config && !c.conteudo) return null

  const cfg = config ? parseMicrosoftGameConfig(config) : {}
  const man = manifesto ? parseAppxManifest(manifesto) : {}

  const pfn = c.pfn ?? (cfg.identidade && cfg.publisher ? familyName(cfg.identidade, cfg.publisher) : undefined)
  if (!pfn) return null

  const pasta = c.conteudo ?? pastaConfig ?? c.pastas[0]
  const nomePasta = c.nomePasta ?? (c.conteudo ? basename(dirname(c.conteudo)) : undefined)
  const nome = cfg.nome ?? man.nome ?? nomePasta ?? c.identidade ?? pfn

  let exe: string | undefined
  if (cfg.exe) {
    for (const p of [pasta, ...c.pastas]) {
      const cand = join(p, cfg.exe)
      if (await existe(cand)) {
        exe = cand
        break
      }
    }
  }

  let lancar: JogoDetectado['lancar']
  if (man.appId) lancar = { tipo: 'aumid', aumid: `${pfn}!${man.appId}` }
  else if (exe) lancar = { tipo: 'exe', caminho: exe, pasta }

  return {
    id: idJogo('xbox', pfn),
    loja: 'xbox',
    idNaLoja: pfn,
    nome,
    instalado: true,
    pasta,
    exe,
    lancar,
    desinstalar: { tipo: 'appx', pfn }
  }
}

export const detectorXbox: Detector = {
  loja: 'xbox',
  async detectar(): Promise<JogoDetectado[]> {
    try {
      const candidatos = await coletarCandidatos()
      const jogos: JogoDetectado[] = []
      for (const c of candidatos) {
        try {
          const j = await montarJogo(c)
          if (j) jogos.push(j)
        } catch {
          /* ignora o pacote com problema */
        }
      }
      return jogos.sort((a, b) => a.nome.localeCompare(b.nome))
    } catch (e) {
      if (e instanceof ErroFonte) throw e // fonte falhou: não é "nenhum jogo"
      return []
    }
  }
}
