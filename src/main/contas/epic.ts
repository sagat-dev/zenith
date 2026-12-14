// Conta Epic Games (Fase 2b): login pelo navegador (authorizationCode) e biblioteca da conta.
// Fonte dos endpoints/client id: Legendary (derrod/legendary, legendary/api/egs.py). O client id/secret
// abaixo são os PÚBLICOS do launcher da Epic (embutidos no Legendary e no Heroic), não são segredo do usuário.
// SEGURANÇA: tokens nunca vão para log nem para mensagem de erro (tudo passa por `limpar`).
import { ajuste, consultar, definirAjuste, executar } from '../banco'
import { emLotes } from '../rede'
import { marcarNaoPossuidos } from './removidos'
import type { ComoLancar } from '../lojas/tipos'
import { idJogo } from '../lojas/tipos'

export interface TokensEpic {
  accessToken: string
  refreshToken: string
  /** epoch ms em que o accessToken expira */
  expiraEm: number
  accountId: string
  displayName?: string
}

const CLIENT_ID = '34a02cf8f4414e29b15921876da36f9a'
const CLIENT_SECRET = 'daafbccc737745039dffe53d94fc76cf'
const HOST_OAUTH = 'https://account-public-service-prod03.ol.epicgames.com'
const HOST_BIBLIOTECA = 'https://library-service.live.use1a.on.epicgames.com'
const HOST_CATALOGO = 'https://catalog-public-service-prod06.ol.epicgames.com'
const USER_AGENT = 'UELauncher/11.0.1-14907503+++Portal+Release-Live Windows/10.0.19041.1.256.64bit'

export const URL_LOGIN_EPIC =
  'https://www.epicgames.com/id/login?redirectUrl=' +
  encodeURIComponent(`https://www.epicgames.com/id/api/redirect?clientId=${CLIENT_ID}&responseType=code`)

const TIMEOUT_MS = 20_000
const TENTATIVAS = 2

let esperaMs = 800
/** Só para testes. */
export function __ajustarEsperaEpic(ms: number): void {
  esperaMs = ms
}

// ---------------------------------------------------------------- utilidades

function limpar(texto: string, t?: Partial<TokensEpic>): string {
  let s = texto
  for (const seg of [t?.accessToken, t?.refreshToken, CLIENT_SECRET]) {
    if (seg) s = s.split(seg).join('***')
  }
  s = s.replace(/\b(bearer|basic)\s+[A-Za-z0-9._~+/=-]+/gi, '$1 ***')
  s = s.replace(/("?(?:access_token|refresh_token|code|exchange_code)"?\s*[:=]\s*"?)[^"&\s,}]+/gi, '$1***')
  return s.replace(/(https?:\/\/[^\s?"'<>)]+)\?[^\s"'<>)]*/g, '$1')
}

function mensagemErro(e: unknown, t?: Partial<TokensEpic>): string {
  if (e instanceof Error) return e.name === 'AbortError' ? 'Tempo esgotado ao falar com a Epic' : limpar(e.message, t)
  return limpar(String(e), t)
}

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Resposta {
  status: number
  json: any
}

async function pedir(url: string, init: RequestInit, rotulo: string, t?: Partial<TokensEpic>): Promise<Resposta> {
  let ultimo = ''
  for (let i = 0; i < TENTATIVAS; i++) {
    if (i > 0) await dormir(esperaMs * 2 ** (i - 1))
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
    try {
      const res = await fetch(url, { ...init, signal: ctl.signal })
      if (res.status >= 500 || res.status === 429) {
        ultimo = `Epic respondeu ${res.status} em ${rotulo}`
        continue
      }
      let json: any = null
      try {
        json = await res.json()
      } catch {
        json = null
      }
      return { status: res.status, json }
    } catch (e) {
      ultimo = `Falha de rede em ${rotulo}: ${mensagemErro(e, t)}`
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error(limpar(ultimo, t))
}

function autenticado(t: TokensEpic): RequestInit {
  return { headers: { Authorization: `bearer ${t.accessToken}`, 'User-Agent': USER_AGENT, Accept: 'application/json' } }
}

// ---------------------------------------------------------------- login

/** Extrai o authorizationCode do JSON mostrado pela página de redirect (ou do texto cru). */
export function codigoDaPaginaEpic(textoPagina: string): string | null {
  if (!textoPagina) return null
  try {
    const j = JSON.parse(textoPagina.trim())
    const c = j?.authorizationCode
    if (typeof c === 'string' && c.length > 0) return c
  } catch {
    /* a página pode ter texto em volta do JSON */
  }
  const m = /"authorizationCode"\s*:\s*"([^"]+)"/.exec(textoPagina)
  return m ? m[1] : null
}

function tokensDaResposta(j: any, anterior?: TokensEpic): TokensEpic {
  const expiraEm = j.expires_at ? Date.parse(j.expires_at) : Date.now() + Number(j.expires_in ?? 7200) * 1000
  return {
    accessToken: String(j.access_token),
    refreshToken: String(j.refresh_token ?? anterior?.refreshToken ?? ''),
    expiraEm: Number.isFinite(expiraEm) ? expiraEm : Date.now() + 7_200_000,
    accountId: String(j.account_id ?? anterior?.accountId ?? ''),
    displayName: j.displayName ?? anterior?.displayName
  }
}

async function tokenOAuth(corpo: Record<string, string>, anterior?: TokensEpic): Promise<TokensEpic> {
  const basic = Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')
  const r = await pedir(
    `${HOST_OAUTH}/account/api/oauth/token`,
    {
      method: 'POST',
      headers: {
        Authorization: `basic ${basic}`,
        'Content-Type': 'application/x-www-form-urlencoded',
        'User-Agent': USER_AGENT
      },
      body: new URLSearchParams({ ...corpo, token_type: 'eg1' }).toString()
    },
    'login da Epic',
    anterior
  )
  if (r.status !== 200 || !r.json?.access_token) {
    const detalhe = r.json?.errorMessage ? limpar(String(r.json.errorMessage), anterior) : `status ${r.status}`
    throw new Error(`A Epic recusou o login: ${detalhe}`)
  }
  return tokensDaResposta(r.json, anterior)
}

export function trocarCodigoEpic(codigo: string): Promise<TokensEpic> {
  return tokenOAuth({ grant_type: 'authorization_code', code: codigo })
}

export function renovarEpic(t: TokensEpic): Promise<TokensEpic> {
  return tokenOAuth({ grant_type: 'refresh_token', refresh_token: t.refreshToken }, t)
}

// ---------------------------------------------------------------- biblioteca

interface RegistroBib {
  namespace: string
  catalogItemId: string
  appName: string
  sandboxType?: string
}

async function listarBiblioteca(t: TokensEpic): Promise<RegistroBib[]> {
  const todos: RegistroBib[] = []
  let cursor: string | null = null
  for (let pagina = 0; pagina < 200; pagina++) {
    const qs = new URLSearchParams({ includeMetadata: 'true' })
    if (cursor) qs.set('cursor', cursor)
    const r = await pedir(`${HOST_BIBLIOTECA}/library/api/public/items?${qs}`, autenticado(t), 'biblioteca da Epic', t)
    if (r.status === 401 || r.status === 403) throw new Error('A Epic negou o acesso à biblioteca: entre de novo na conta')
    if (r.status !== 200) throw new Error(`A Epic respondeu ${r.status} na biblioteca`)
    for (const rec of r.json?.records ?? []) {
      if (rec?.appName && rec?.namespace && rec?.catalogItemId) {
        todos.push({
          namespace: String(rec.namespace),
          catalogItemId: String(rec.catalogItemId),
          appName: String(rec.appName),
          sandboxType: rec.sandboxType
        })
      }
    }
    cursor = r.json?.responseMetadata?.nextCursor ?? null
    if (!cursor) break
  }
  return todos
}

interface ItemCatalogo {
  title?: string
  keyImages?: { type?: string; url?: string }[]
  categories?: { path?: string }[]
  mainGameItem?: unknown
  mainGameItemList?: unknown[]
}

const TTL_CATALOGO_MS = 7 * 24 * 3600 * 1000
const TIPOS_IMAGEM = new Set(['DieselGameBoxTall', 'OfferImageTall', 'Thumbnail', 'DieselGameBox', 'OfferImageWide', 'DieselStoreFrontWide'])

/** Só o que o Zenith usa de cada item do catálogo (o cache fica pequeno). */
export function reduzirItem(item: any): ItemCatalogo {
  return {
    title: item?.title,
    keyImages: (item?.keyImages ?? []).filter((k: any) => TIPOS_IMAGEM.has(k?.type)).map((k: any) => ({ type: k.type, url: k.url })),
    categories: (item?.categories ?? []).map((c: any) => ({ path: c?.path })),
    mainGameItem: item?.mainGameItem ? true : undefined,
    mainGameItemList: item?.mainGameItemList?.length ? [1] : undefined
  }
}

type CacheCatalogo = Record<string, { em: number; item: ItemCatalogo | null }>
function lerCacheCatalogo(): CacheCatalogo {
  try {
    const v = JSON.parse(ajuste('epic:catalogo') ?? '{}')
    return v && typeof v === 'object' ? v : {}
  } catch {
    return {}
  }
}

/** Quais itens ainda precisam ir à Epic (novos ou com cache vencido). Puro. */
export function idsParaBuscar(registros: { catalogItemId: string }[], cache: CacheCatalogo, agora = Date.now()): string[] {
  const ids = new Set<string>()
  for (const r of registros) {
    const c = cache[r.catalogItemId]
    if (!c || agora - c.em > TTL_CATALOGO_MS) ids.add(r.catalogItemId)
  }
  return [...ids]
}

/** Catálogo com cache de 7 dias (guardado em ajustes): só busca os ids novos, 4 consultas por vez. `completo` = nenhuma consulta falhou. */
async function buscarCatalogo(t: TokensEpic, registros: RegistroBib[]): Promise<{ mapa: Map<string, ItemCatalogo>; completo: boolean }> {
  const cache = lerCacheCatalogo()
  const faltam = new Set(idsParaBuscar(registros, cache))
  const porNs = new Map<string, string[]>()
  for (const r of registros) {
    if (!faltam.has(r.catalogItemId)) continue
    faltam.delete(r.catalogItemId)
    const l = porNs.get(r.namespace) ?? []
    l.push(r.catalogItemId)
    porNs.set(r.namespace, l)
  }
  const lotes: { ns: string; ids: string[] }[] = []
  for (const [ns, ids] of porNs) for (let i = 0; i < ids.length; i += 50) lotes.push({ ns, ids: ids.slice(i, i + 50) })
  let completo = true
  const agora = Date.now()
  await emLotes(lotes, 4, async ({ ns, ids }) => {
    const qs = new URLSearchParams()
    for (const id of ids) qs.append('id', id)
    qs.set('includeMainGameDetails', 'true')
    qs.set('country', 'BR')
    qs.set('locale', 'pt-BR')
    try {
      const r = await pedir(`${HOST_CATALOGO}/catalog/api/shared/namespace/${encodeURIComponent(ns)}/bulk/items?${qs}`, autenticado(t), 'catálogo da Epic', t)
      if (r.status !== 200 || !r.json || typeof r.json !== 'object') {
        completo = false // item sem catálogo é ignorado, mas não vira "não é jogo" no cache
        return
      }
      for (const id of ids) cache[id] = { em: agora, item: r.json[id] ? reduzirItem(r.json[id]) : null }
    } catch {
      completo = false
    }
  })
  if (lotes.length > 0) definirAjuste('epic:catalogo', JSON.stringify(cache))
  const mapa = new Map<string, ItemCatalogo>()
  for (const r of registros) {
    const c = cache[r.catalogItemId]
    if (c?.item) mapa.set(r.catalogItemId, c.item)
  }
  return { mapa, completo }
}

/** É um jogo "de verdade" (não DLC, extra digital, engine, ferramenta)? Mesma ideia do Legendary/Heroic. */
function ehJogo(item: ItemCatalogo | undefined, reg: RegistroBib): boolean {
  if (!item?.title) return false
  if (reg.namespace === 'ue') return false
  if (item.mainGameItem || (item.mainGameItemList && item.mainGameItemList.length > 0)) return false
  const cats = (item.categories ?? []).map((c) => String(c.path ?? '').toLowerCase())
  if (cats.some((c) => c === 'addons' || c.startsWith('addons/') || c === 'digitalextras' || c === 'plugins' || c === 'editors')) return false
  return cats.includes('games')
}

const normalizarNome = (n: string): string => n.toLowerCase().replace(/[™®©:]/g, ' ').replace(/\s+/g, ' ').trim()
const soAlfaNum = (n: string): string => normalizarNome(n).replace(/[^a-z0-9]/g, '')

const uriEpic = (r: RegistroBib, acao: 'install' | 'launch'): string =>
  `com.epicgames.launcher://apps/${r.namespace}%3A${r.catalogItemId}%3A${r.appName}?action=${acao}${acao === 'launch' ? '&silent=true' : ''}`

export async function sincronizarBibliotecaEpic(t: TokensEpic): Promise<{ possuidos: number; novos: number }> {
  const registros = await listarBiblioteca(t)
  const { mapa: catalogo, completo } = await buscarCatalogo(t, registros)

  const vistos = new Set<string>()
  const jogos: { reg: RegistroBib; titulo: string; capa: string | null; heroi: string | null }[] = []
  const imagem = (item: ItemCatalogo | undefined, tipos: string[]) => {
    for (const tp of tipos) {
      const u = item?.keyImages?.find((k) => k.type === tp)?.url
      if (u) return u
    }
    return null
  }
  for (const reg of registros) {
    const item = catalogo.get(reg.catalogItemId)
    if (!ehJogo(item, reg) || vistos.has(reg.appName)) continue
    vistos.add(reg.appName)
    jogos.push({
      reg,
      titulo: String(item!.title).trim(),
      capa: imagem(item, ['DieselGameBoxTall', 'OfferImageTall', 'Thumbnail']),
      heroi: imagem(item, ['DieselGameBox', 'OfferImageWide', 'DieselStoreFrontWide'])
    })
  }

  const existentes = consultar<{ id: string; id_loja: string; nome: string; instalado: number }>(
    "SELECT id, id_loja, nome, instalado FROM jogos WHERE loja = 'epic'"
  )
  const agora = Date.now()
  let novos = 0
  const linhaDoApp = new Map<string, string>() // appName → id da linha (o RDR2 instalado tem id "epic:pasta-...")
  executar('BEGIN')
  try {
    for (const { reg, titulo, capa, heroi } of jogos) {
      const id = idJogo('epic', reg.appName)
      const instalar = JSON.stringify({ tipo: 'uri', uri: uriEpic(reg, 'install') } satisfies ComoLancar)
      const lancar = JSON.stringify({ tipo: 'uri', uri: uriEpic(reg, 'launch') } satisfies ComoLancar)
      const nomeN = normalizarNome(titulo)
      const chaveN = soAlfaNum(titulo)
      // Mesmo jogo já detectado pelo registro (id "epic:pasta-...") ou com nome igual: reaproveita, sem duplicar.
      const dup = existentes.find(
        (e) =>
          e.id === id ||
          (e.id !== id && (normalizarNome(e.nome) === nomeN || (e.id_loja.startsWith('pasta-') && soAlfaNum(e.id_loja.slice(6)) === chaveN)))
      )
      linhaDoApp.set(reg.appName, dup?.id ?? id)
      if (dup) {
        // Não mexe em lancar/instalado/pasta/status/nota/oculto do que já existe (só completa o que falta).
        executar(
          `UPDATE jogos SET possuido = 1, instalar = ?, lancar = COALESCE(lancar, ?), capa_url = COALESCE(?, capa_url), heroi_url = COALESCE(?, heroi_url) WHERE id = ?`,
          [instalar, dup.instalado ? null : lancar, capa, heroi, dup.id]
        )
      } else {
        executar(
          `INSERT INTO jogos (id, loja, id_loja, nome, instalado, possuido, lancar, instalar, status, criado_em, visto_em, capa_url, heroi_url)
           VALUES (?, 'epic', ?, ?, 0, 1, ?, ?, 'backlog', ?, ?, ?, ?)`,
          [id, reg.appName, titulo, lancar, instalar, agora, agora, capa, heroi]
        )
        existentes.push({ id, id_loja: reg.appName, nome: titulo, instalado: 0 })
        novos++
      }
    }
    executar('COMMIT')
  } catch (e) {
    try {
      executar('ROLLBACK')
    } catch {
      /* sem transação */
    }
    throw new Error(mensagemErro(e, t))
  }
  if (completo) marcarNaoPossuidos('epic', new Set(linhaDoApp.values()))
  await gravarTempoDeJogo(t, linhaDoApp)
  return { possuidos: jogos.length, novos }
}

/**
 * Tempo de jogo registrado pela Epic (o mesmo do "Você jogou" do launcher).
 * GET library-service .../library/api/public/playtime/account/<accountId>/all → [{ artifactId (= appName), totalTime (segundos) }].
 * Testado com a conta dele em 2026-12-14 (48 itens; RDR2 = "Heather"). Falhar aqui não derruba a sincronização.
 */
async function gravarTempoDeJogo(t: TokensEpic, linhaDoApp: Map<string, string>): Promise<void> {
  try {
    const r = await pedir(`${HOST_BIBLIOTECA}/library/api/public/playtime/account/${encodeURIComponent(t.accountId)}/all`, autenticado(t), 'tempo de jogo', t)
    const itens = r.json as { artifactId?: string; totalTime?: number }[]
    if (r.status !== 200 || !Array.isArray(itens)) return
    for (const it of itens) {
      const id = it.artifactId && linhaDoApp.get(it.artifactId)
      if (id && typeof it.totalTime === 'number') executar('UPDATE jogos SET minutos_loja = ? WHERE id = ?', [Math.round(it.totalTime / 60), id])
    }
  } catch {
    /* sem tempo da Epic desta vez */
  }
}

// ---------------------------------------------------------------- conquistas

/**
 * NÃO SUPORTADO. As conquistas da Epic vivem no EOS (Epic Online Services) por sandbox/deployment de cada jogo
 * e a Epic não expõe um endpoint público/estável para o token do launcher (nem o Legendary nem o Heroic
 * implementam isso; a loja web usa GraphQL com cookies do site). Sem fonte confirmada, não inventamos endpoint.
 */
export async function sincronizarConquistasEpic(
  _t: TokensEpic,
  _op: { jogoIds?: string[]; aoProgresso?: (f: number, total: number) => void } = {}
): Promise<{ suportado: boolean; jogos: number; erros: string[] }> {
  return { suportado: false, jogos: 0, erros: [] }
}
