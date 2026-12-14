// Conta Xbox (conta pessoal da Microsoft): login OAuth (app registrado pelo USUÁRIO no Azure, cliente público),
// cadeia MSA -> token de usuário Xbox Live -> XSTS, biblioteca (titlehub) e conquistas (achievements v2).
// SEGURANÇA: tokens, code e XSTS nunca vão para log nem mensagem de erro (tudo passa por `limpar`).
// Fontes (de memória do protocolo usado por OpenXbox/xbox-webapi-python, authentication/manager.py, api/provider/titlehub e
// achievements; NÃO consegui reabrir o código no GitHub nesta sessão, os raw/blob deram 404). NÃO validado com conta real.
import { ajuste, apagarJogos, consultar, executar } from '../banco'
import type { ComoLancar } from '../lojas/tipos'
import { idJogo } from '../lojas/tipos'
import { jogavelNoPc, TTL_NEGATIVO_MS } from './xboxPc'
import { emLotes, fetchComTimeout } from '../rede'
import { marcarNaoPossuidos } from './removidos'

export interface TokensXbox {
  accessToken: string
  refreshToken: string
  expiraEm: number
  uhs: string
  xsts: string
  xstsExpiraEm: number
  xuid: string
  gamertag?: string
}

/** Redirect que o usuário cadastra no Azure (plataforma "Aplicativos móveis e de área de trabalho"). */
export const REDIRECT_XBOX = 'https://login.microsoftonline.com/common/oauth2/nativeclient'
// Endpoint v2 da plataforma de identidade (contas pessoais = "consumers"), o mesmo que launchers como o Prism usam
// com apps registrados no Azure. O login.live.com antigo recusa o redirect "nativeclient" desses apps
// (invalid_request: redirect_uri), visto no 1º teste dele em 2026-12-14.
const ESCOPO = 'XboxLive.signin offline_access'
const HOST_MSA = 'https://login.microsoftonline.com/consumers/oauth2/v2.0'

const TIMEOUT_MS = 20_000
const TENTATIVAS = 2
const CONCORRENCIA = 3
let esperaMs = 800

/** Só para testes. */
export function __ajustarEsperaXbox(ms: number): void {
  esperaMs = ms
}

// ---------------------------------------------------------------- utilidades

function limpar(texto: string, t?: Partial<TokensXbox>): string {
  let s = texto
  for (const seg of [t?.accessToken, t?.refreshToken, t?.xsts, t?.uhs]) {
    if (seg) for (const f of new Set([seg, encodeURIComponent(seg)])) s = s.split(f).join('***')
  }
  s = s.replace(/XBL3\.0 x=[^\s"']*/gi, 'XBL3.0 x=***')
  s = s.replace(/\b(code|access_token|refresh_token|RpsTicket)(=|":\s*")[^\s&"']*/gi, '$1$2***')
  return s.replace(/(https?:\/\/[^\s?"'<>)]+)\?[^\s"'<>)]*/g, '$1')
}

function msg(e: unknown, t?: Partial<TokensXbox>): string {
  if (e instanceof Error) return e.name === 'AbortError' ? 'Tempo esgotado ao falar com a Xbox' : limpar(e.message, t)
  return limpar(String(e), t)
}

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Resp {
  status: number
  corpo: string
}

interface Pedido {
  metodo?: 'GET' | 'POST'
  headers?: Record<string, string>
  corpo?: string
}

/** Timeout de 20 s e 2 tentativas (rede/5xx/429 com espera). 4xx volta para quem chamou decidir. */
async function pedir(url: string, p: Pedido = {}, t?: Partial<TokensXbox>): Promise<Resp> {
  const nomeCurto = limpar(url)
  let ultimo = ''
  for (let i = 0; i < TENTATIVAS; i++) {
    if (i > 0) await dormir(esperaMs * 2 ** (i - 1))
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
    try {
      const res = await fetch(url, {
        method: p.metodo ?? 'GET',
        signal: ctl.signal,
        headers: { Accept: 'application/json', 'User-Agent': 'Zenith/1.0', ...p.headers },
        body: p.corpo
      })
      if (res.status === 429) {
        ultimo = `A Xbox pediu para esperar (429) em ${nomeCurto}`
        const ra = Number(res.headers?.get?.('retry-after'))
        if (i < TENTATIVAS - 1) await dormir(Number.isFinite(ra) && ra > 0 ? Math.min(ra * 1000, 15_000) : esperaMs * 4)
        continue
      }
      if (res.status >= 500) {
        ultimo = `A Xbox respondeu ${res.status} em ${nomeCurto}`
        continue
      }
      return { status: res.status, corpo: await res.text() }
    } catch (e) {
      ultimo = `Falha de rede em ${nomeCurto}: ${msg(e, t)}`
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error(limpar(ultimo, t))
}

function json(r: Resp): any {
  try {
    return JSON.parse(r.corpo)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- login

export function urlLoginXbox(clientId: string): string {
  const qs =
    `client_id=${encodeURIComponent(clientId)}&response_type=code&prompt=select_account` +
    `&scope=${encodeURIComponent(ESCOPO)}&redirect_uri=${encodeURIComponent(REDIRECT_XBOX)}`
  return `${HOST_MSA}/authorize?${qs}`
}

/** Extrai o `code` do redirect final. null se a URL não for o redirect do app ou não tiver código. */
export function codigoDaUrlXbox(url: string): string | null {
  try {
    const u = new URL(url)
    const alvo = new URL(REDIRECT_XBOX)
    if (u.hostname !== alvo.hostname || u.pathname.replace(/\/$/, '') !== alvo.pathname) return null
    return u.searchParams.get('code') || null
  } catch {
    return null
  }
}

const ERROS_XERR: Record<number, string> = {
  2148916227: 'A conta Xbox foi banida ou suspensa',
  2148916233: 'Esta conta Microsoft não tem perfil Xbox: entre uma vez em xbox.com para criar o gamertag e tente de novo',
  2148916235: 'A Xbox não está disponível no país desta conta',
  2148916236: 'A conta precisa de verificação de adulto no site da Xbox',
  2148916237: 'A conta precisa de verificação de adulto no site da Xbox',
  2148916238: 'Conta de menor de idade: um responsável precisa autorizar no grupo Família da Microsoft'
}

function erroXerr(r: Resp, t?: Partial<TokensXbox>): Error {
  const j = json(r)
  const x = Number(j?.XErr)
  if (x && ERROS_XERR[x]) return new Error(ERROS_XERR[x])
  if (x) return new Error(`A Xbox recusou a autorização (código ${x})`)
  return new Error(limpar(`A Xbox respondeu ${r.status} na autorização`, t))
}

interface Msa {
  accessToken: string
  refreshToken: string
  expiraEm: number
}

async function pedirTokenMsa(clientId: string, extra: Record<string, string>, antigo?: Partial<TokensXbox>): Promise<Msa> {
  const corpo = new URLSearchParams({ client_id: clientId, scope: ESCOPO, redirect_uri: REDIRECT_XBOX, ...extra })
  const r = await pedir(
    `${HOST_MSA}/token`,
    { metodo: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, corpo: corpo.toString() },
    antigo
  )
  const j = json(r)
  if (r.status !== 200 || !j?.access_token) {
    if (r.status === 400 || r.status === 401) {
      const d = String(j?.error_description ?? '')
      if (/AADSTS|redirect|client/i.test(d) && !/expired|revoked|grant/i.test(d)) {
        throw new Error('A Microsoft recusou o app: confira o client id e o redirect cadastrados no Azure')
      }
      throw new Error('A Microsoft recusou o login (código ou sessão expirados): entre de novo')
    }
    throw new Error(`A Microsoft respondeu ${r.status} no login`)
  }
  return {
    accessToken: String(j.access_token),
    refreshToken: String(j.refresh_token ?? antigo?.refreshToken ?? ''),
    expiraEm: Date.now() + Number(j.expires_in ?? 3600) * 1000
  }
}

async function cadeiaXbox(msa: Msa, antigo?: TokensXbox): Promise<TokensXbox> {
  const parcial: Partial<TokensXbox> = { accessToken: msa.accessToken, refreshToken: msa.refreshToken }
  const cab = { 'Content-Type': 'application/json', 'x-xbl-contract-version': '1' }
  // 1) token de usuário
  const ru = await pedir(
    'https://user.auth.xboxlive.com/user/authenticate',
    {
      metodo: 'POST',
      headers: cab,
      corpo: JSON.stringify({
        Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `d=${msa.accessToken}` },
        RelyingParty: 'http://auth.xboxlive.com',
        TokenType: 'JWT'
      })
    },
    parcial
  )
  const ju = json(ru)
  if (ru.status !== 200 || !ju?.Token) throw erroXerr(ru, parcial)
  // 2) XSTS
  const rx = await pedir(
    'https://xsts.auth.xboxlive.com/xsts/authorize',
    {
      metodo: 'POST',
      headers: cab,
      corpo: JSON.stringify({
        Properties: { SandboxId: 'RETAIL', UserTokens: [String(ju.Token)] },
        RelyingParty: 'http://xboxlive.com',
        TokenType: 'JWT'
      })
    },
    parcial
  )
  const jx = json(rx)
  if (rx.status !== 200 || !jx?.Token) throw erroXerr(rx, parcial)
  const xui = jx.DisplayClaims?.xui?.[0] ?? {}
  if (!xui.uhs || !xui.xid) throw new Error('A Xbox não devolveu o perfil (xuid) da conta')
  const notAfter = Date.parse(String(jx.NotAfter ?? ''))
  return {
    accessToken: msa.accessToken,
    refreshToken: msa.refreshToken,
    expiraEm: msa.expiraEm,
    uhs: String(xui.uhs),
    xsts: String(jx.Token),
    xstsExpiraEm: Number.isFinite(notAfter) ? notAfter : Date.now() + 12 * 3600_000,
    xuid: String(xui.xid),
    gamertag: xui.gtg ? String(xui.gtg) : antigo?.gamertag
  }
}

export async function trocarCodigoXbox(clientId: string, codigo: string): Promise<TokensXbox> {
  const msa = await pedirTokenMsa(clientId, { grant_type: 'authorization_code', code: codigo })
  return cadeiaXbox(msa)
}

export async function renovarXbox(clientId: string, t: TokensXbox): Promise<TokensXbox> {
  const msa = await pedirTokenMsa(clientId, { grant_type: 'refresh_token', refresh_token: t.refreshToken }, t)
  return cadeiaXbox(msa, t)
}

// ---------------------------------------------------------------- chamadas autenticadas

async function xbl(url: string, t: TokensXbox, versao: string, p: Pedido = {}): Promise<Resp> {
  const r = await pedir(
    url,
    {
      ...p,
      headers: {
        Authorization: `XBL3.0 x=${t.uhs};${t.xsts}`,
        'x-xbl-contract-version': versao,
        'Accept-Language': 'pt-BR',
        ...(p.corpo ? { 'Content-Type': 'application/json' } : {}),
        ...p.headers
      }
    },
    t
  )
  if (r.status === 401) throw new Error('A Xbox negou o acesso: a sessão expirou, entre de novo')
  return r
}

// ---------------------------------------------------------------- biblioteca

export interface TituloXbox {
  titleId: string
  nome: string
  pfn?: string
  scid?: string
  capa?: string
  heroi?: string
  ultima?: number | null
  atual: number
  total: number
  gs: number
  /** Aparelhos do título no titlehub: PC, XboxOne, XboxSeries, Xbox360, Android, iOS. */
  aparelhos: string[]
  /** Tem conquistas? Jogos novos vêm com totalAchievements = 0 no resumo mesmo tendo (ex.: Fortnite), por isso olha também o gamerscore. */
  temConquistas: boolean
  /** XboxOriginalGame = jogo do primeiro Xbox (aparece como "PC" no titlehub, mas não roda no PC). */
  tipoMidia: string
  /** Está no catálogo do Game Pass agora (não diz se ele comprou: a Microsoft não libera a coleção para apps de fora). */
  gamePass: boolean
  /** A loja ainda oferece o título para baixar/comprar. */
  aVenda: boolean
  /** StoreId (ex. 9NBLGGH4R315), se o titlehub trouxer. */
  productId?: string
  /** Só clássicos: a Microsoft tem pacote para PC? (displaycatalog; undefined = não consultado/sem rede). */
  pcReal?: boolean
}

const https = (u: unknown): string | null => (typeof u === 'string' && u ? u.replace(/^http:\/\//i, 'https://') : null)

function imagem(imgs: any[], tipos: string[]): string | undefined {
  for (const tp of tipos) {
    const m = imgs.find((i) => String(i?.type ?? '').toLowerCase() === tp.toLowerCase() && i?.url)
    if (m) return https(m.url) ?? undefined
  }
  return undefined
}

function interpretarTitulo(x: any): TituloXbox | null {
  if (!x?.titleId) return null
  const tipo = String(x.type ?? 'Game')
  if (tipo.toLowerCase() !== 'game') return null
  const imgs: any[] = Array.isArray(x.images) ? x.images : []
  const ach = x.achievement ?? {}
  const ult = Date.parse(String(x.titleHistory?.lastTimePlayed ?? ''))
  return {
    titleId: String(x.titleId),
    nome: String(x.name ?? '').trim(),
    pfn: x.pfn ? String(x.pfn) : undefined,
    scid: x.serviceConfigId ? String(x.serviceConfigId) : x.detail?.serviceConfigId ? String(x.detail.serviceConfigId) : undefined,
    capa: imagem(imgs, ['Poster', 'BoxArt']),
    heroi: imagem(imgs, ['SuperHeroArt', 'Hero']),
    ultima: Number.isFinite(ult) && ult > Date.UTC(2000, 0, 1) ? ult : null,
    atual: Number(ach.currentAchievements ?? 0) || 0,
    total: Number(ach.totalAchievements ?? 0) || 0,
    gs: Number(ach.currentGamerscore ?? 0) || 0,
    aparelhos: Array.isArray(x.devices) ? x.devices.map(String) : [],
    tipoMidia: String(x.mediaItemType ?? ''),
    gamePass: x.gamePass?.isGamePass === true,
    productId: /^[0-9A-Z]{12}$/i.test(String(x.detail?.productId ?? x.productId ?? '')) ? String(x.detail?.productId ?? x.productId).toUpperCase() : undefined,
    aVenda: !Array.isArray(x.detail?.availabilities) || x.detail.availabilities.length > 0,
    temConquistas: Number(ach.totalAchievements) > 0 || Number(ach.currentAchievements) > 0 || Number(ach.totalGamerscore) > 0
  }
}

/** Minutos jogados (userstats MinutesPlayed), em lotes de 10 jogos por pedido (mais que isso dá TooManyTitleIdsOrScidRequestedError).
 *  Formato que funciona (testado com a conta dele em 2026-12-14): contrato 1,
 *  `{ requestedusers: [xuid], requestedscids: [{ scid, requestedstats: ['MinutesPlayed'] }] }`
 *  → `users[0].scids[].stats[{ statname, value }]`. Os formatos com titleId/arrayOfXuids dão 400. */
async function minutosJogados(t: TokensXbox, titulos: TituloXbox[]): Promise<Map<string, number>> {
  const out = new Map<string, number>()
  const porScid = new Map<string, string>()
  for (const ti of titulos) if (ti.scid && !/^0{8}-/.test(ti.scid)) porScid.set(ti.scid.toLowerCase(), ti.titleId)
  const scids = [...porScid.keys()]
  for (let i = 0; i < scids.length; i += 10) {
    try {
      const r = await xbl('https://userstats.xboxlive.com/batch', t, '1', {
        metodo: 'POST',
        corpo: JSON.stringify({
          requestedusers: [t.xuid],
          requestedscids: scids.slice(i, i + 10).map((scid) => ({ scid, requestedstats: ['MinutesPlayed'] }))
        })
      })
      if (r.status !== 200) continue
      for (const u of json(r)?.users ?? []) {
        for (const sc of u?.scids ?? []) {
          const titleId = porScid.get(String(sc?.scid ?? '').toLowerCase())
          const st = (sc?.stats ?? []).find((x: any) => String(x?.statname ?? x?.name).toLowerCase() === 'minutesplayed')
          const v = Number(st?.value)
          if (titleId && Number.isFinite(v) && v > 0) out.set(titleId, Math.round(v))
        }
      }
    } catch (e) {
      if (/expirou/.test((e as Error).message)) throw e
      /* tempo de jogo é opcional */
    }
  }
  return out
}

export async function sincronizarBibliotecaXbox(t: TokensXbox): Promise<{ possuidos: number; novos: number; gamerscore?: number }> {
  const url =
    `https://titlehub.xboxlive.com/users/xuid(${t.xuid})/titles/titlehistory/decoration/achievement,image,detail,scid,gamepass` +
    `?maxItems=2000`
  const r = await xbl(url, t, '2')
  const j = json(r)
  if (r.status !== 200 || !j || !Array.isArray(j.titles)) throw new Error(`A Xbox respondeu ${r.status} na biblioteca`)
  const titulos: TituloXbox[] = []
  const vistos = new Set<string>()
  for (const x of j.titles) {
    const ti = interpretarTitulo(x)
    if (ti && !vistos.has(ti.titleId)) {
      vistos.add(ti.titleId)
      titulos.push(ti)
    }
  }

  // Gamerscore conta tudo (é o da conta), mas a biblioteca só leva jogos de PC: os de console/celular
  // ele não tem como instalar (pedido dele em 2026-12-14).
  const gamerscoreTotal = titulos.reduce((a, ti) => a + ti.gs, 0)
  const todos = titulos.length
  // Os que já estão no PC (linha xbox:<pfn> do detector local) entram sempre, mesmo se estiverem no Game Pass.
  const locais = new Set(
    consultar<{ id_loja: string }>("SELECT id_loja FROM jogos WHERE loja = 'xbox' AND id_loja NOT LIKE 'title-%'").map((r) => String(r.id_loja).toLowerCase())
  )
  const incluirGp = ajuste('xbox:incluir_gamepass') === '1'
  // Clássicos (1º Xbox/360) marcados como PC no titlehub: confere no displaycatalog se existe pacote para PC.
  await emLotes(
    titulos.filter((ti) => ehClassico(ti) && ti.aparelhos.includes('PC') && !doLocalPfn(ti, locais)),
    4,
    async (ti) => {
      const pc = await jogavelNoPc(ti.titleId, ti.nome)
      if (pc != null) ti.pcReal = pc
      if (pc && !ti.productId) ti.productId = ajuste(`xbox:productid:${ti.titleId}`) ?? undefined
    }
  )
  const possuidos = lerPossuidosXbox()
  const doLocal = (ti: TituloXbox) => !!ti.pfn && locais.has(ti.pfn.toLowerCase())
  // Lista para ele marcar os que comprou: só ficaram de fora por serem Game Pass.
  const gpLista = titulos
    .filter((ti) => !doLocal(ti) && tituloEntra(ti, true) && !tituloEntra(ti, false))
    .map((ti) => ({ titleId: ti.titleId, nome: ti.nome || `Xbox ${ti.titleId}`, ...(ti.capa ? { capa: ti.capa } : {}) }))
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
  executar('INSERT OR REPLACE INTO ajustes (chave, valor) VALUES (?, ?)', ['xbox:gamepass_lista', JSON.stringify(gpLista)])
  titulos.splice(0, titulos.length, ...titulos.filter((ti) => doLocal(ti) || tituloEntra(ti, incluirGp, possuidos)))
  await emLotes(
    titulos.filter((ti) => ti.pfn && !ti.productId),
    4,
    async (ti) => {
      ti.productId = await productIdXbox(ti.pfn!, ti.titleId)
    }
  )
  removerForaDoPc(new Set(titulos.map((ti) => ti.titleId)))
  void todos

  // tempo de jogo (melhor esforço: se a Xbox recusar, a biblioteca segue sem horas)
  const minutos = await minutosJogados(t, titulos)

  const agora = Date.now()
  let novos = 0
  const vistosIds = new Set<string>()
  executar('BEGIN')
  try {
    for (const ti of titulos) {
      const existente = ti.pfn
        ? consultar<{ id: string }>("SELECT id FROM jogos WHERE loja = 'xbox' AND LOWER(id_loja) = LOWER(?)", [ti.pfn])[0]?.id
        : undefined
      const id = existente ?? idJogo('xbox', `title-${ti.titleId}`)
      vistosIds.add(id)
      const uriInst = uriInstalarXbox(ti.pfn, ti.productId)
      const instalar = uriInst ? JSON.stringify({ tipo: 'uri', uri: uriInst } satisfies ComoLancar) : null
      const nome = ti.nome || `Xbox ${ti.titleId}`
      const min = minutos.get(ti.titleId) ?? null
      const temConq = ti.temConquistas ? 1 : 0
      const jaExiste = existente != null || consultar<{ id: string }>('SELECT id FROM jogos WHERE id = ?', [id]).length > 0
      if (!jaExiste) {
        executar(
          `INSERT INTO jogos (id, loja, id_loja, nome, instalado, possuido, minutos_loja, ultima_vez, instalar,
                              tem_conquistas, capa_url, heroi_url, status, criado_em, visto_em)
           VALUES (?, 'xbox', ?, ?, 0, 1, ?, ?, ?, ?, ?, ?, 'backlog', ?, ?)`,
          [id, `title-${ti.titleId}`, nome, min, ti.ultima ?? null, instalar, temConq, ti.capa ?? null, ti.heroi ?? null, agora, agora]
        )
        novos++
      } else {
        // Nunca mexe em instalado, pasta, lancar, status, nota, oculto, nome.
        executar(
          `UPDATE jogos SET possuido = 1,
             minutos_loja = COALESCE(?, minutos_loja),
             ultima_vez = CASE WHEN ? IS NULL THEN ultima_vez ELSE MAX(COALESCE(ultima_vez, 0), ?) END,
             instalar = COALESCE(?, instalar),
             tem_conquistas = CASE WHEN conquistas_sinc_em IS NOT NULL AND tem_conquistas IS NOT NULL THEN tem_conquistas ELSE ? END,
             capa_url = COALESCE(capa_url, ?), heroi_url = COALESCE(heroi_url, ?),
             nome = CASE WHEN nome IS NULL OR TRIM(nome) = '' THEN ? ELSE nome END
           WHERE id = ?`,
          [min, ti.ultima ?? null, ti.ultima ?? null, instalar, temConq, ti.capa ?? null, ti.heroi ?? null, nome, id]
        )
      }
      executar('INSERT OR REPLACE INTO ajustes (chave, valor) VALUES (?, ?)', [`xbox:titleid:${id}`, ti.titleId])
      executar('INSERT OR REPLACE INTO ajustes (chave, valor) VALUES (?, ?)', [
        `xbox:remoto:${id}`,
        JSON.stringify({ atual: ti.atual, total: ti.total, tem: ti.temConquistas })
      ])
    }
    executar('COMMIT')
  } catch (e) {
    try {
      executar('ROLLBACK')
    } catch {
      /* sem transação */
    }
    throw new Error(msg(e, t))
  }
  marcarNaoPossuidos('xbox', vistosIds)
  return { possuidos: titulos.length, novos, gamerscore: gamerscoreTotal }
}

/** Fica na biblioteca: jogo de PC que dá para instalar. Sai: console/celular, jogos do primeiro Xbox,
 *  demos, os que saíram da loja e (se ele não pedir) os que estão no Game Pass. */
export const ehClassico = (ti: Pick<TituloXbox, 'tipoMidia'>): boolean => ti.tipoMidia === 'XboxOriginalGame' || ti.tipoMidia === 'Xbox360Game'
const doLocalPfn = (ti: TituloXbox, locais: Set<string>): boolean => !!ti.pfn && locais.has(ti.pfn.toLowerCase())

export function tituloEntra(ti: TituloXbox, incluirGamePass: boolean, possuidos?: Set<string>): boolean {
  if (ti.aparelhos.length > 0 && !ti.aparelhos.includes('PC')) return false
  // Xbox clássico/360: só os que a Microsoft marca como jogáveis no PC (pedido dele)
  if (ehClassico(ti) && (!ti.aparelhos.includes('PC') || ti.pcReal === false)) return false
  if (/\b(demo|trial)\b/i.test(ti.nome)) return false
  if (!ti.aVenda) return false
  if (ti.gamePass && !incluirGamePass && !possuidos?.has(ti.titleId)) return false
  return true
}

/** titleIds que ele marcou como comprados (Game Pass). */
export function lerPossuidosXbox(): Set<string> {
  try {
    const v = JSON.parse(ajuste('xbox:possuidos') ?? '[]')
    return new Set(Array.isArray(v) ? v.map(String) : [])
  } catch {
    return new Set()
  }
}

/** Instalar pelo app Xbox (msxbox://game/?productId=<StoreId>); sem productId cai na Microsoft Store. */
export function uriInstalarXbox(pfn?: string, productId?: string): string | null {
  if (productId) return `msxbox://game/?productId=${productId}`
  return pfn ? `ms-windows-store://pdp/?PFN=${pfn}` : null
}

/** StoreId pela família do pacote (displaycatalog), com cache em `ajustes xbox:productid:<titleId>`. */
export async function productIdXbox(pfn: string, titleId: string): Promise<string | undefined> {
  const chave = `xbox:productid:${titleId}`
  const c = ajuste(chave)
  if (c) return c
  // Falhou (ou a loja não tem) há pouco: não insiste por 7 dias.
  const falhaEm = Number(ajuste(`xbox:productid_falha:${titleId}`))
  if (falhaEm && Date.now() - falhaEm < TTL_NEGATIVO_MS) return undefined
  const lembrarFalha = (): void => {
    executar('INSERT OR REPLACE INTO ajustes (chave, valor) VALUES (?, ?)', [`xbox:productid_falha:${titleId}`, String(Date.now())])
  }
  try {
    const r = await fetchComTimeout(
      `https://displaycatalog.mp.microsoft.com/v7.0/products/lookup?alternateId=PackageFamilyName&value=${encodeURIComponent(pfn)}&market=BR&languages=pt-br&fieldsTemplate=details`
    )
    if (!r.ok) {
      if (r.status === 404) lembrarFalha() // 429/5xx: tenta de novo na próxima
      return undefined
    }
    const id = String(((await r.json()) as any)?.Products?.[0]?.ProductId ?? '')
    if (!/^[0-9A-Z]{12}$/i.test(id)) {
      lembrarFalha()
      return undefined
    }
    executar('INSERT OR REPLACE INTO ajustes (chave, valor) VALUES (?, ?)', [chave, id.toUpperCase()])
    return id.toUpperCase()
  } catch {
    return undefined
  }
}

/** Tira da biblioteca os títulos do Xbox que não são de PC (só os que vieram do histórico, nunca os instalados
 *  nem os que têm sessão, nota, status, ocultação ou nome dele). */
function removerForaDoPc(manter: Set<string>): void {
  const linhas = consultar<{ id: string; titulo: string }>(
    `SELECT j.id, a.valor AS titulo FROM jogos j JOIN ajustes a ON a.chave = 'xbox:titleid:' || j.id
     WHERE j.loja = 'xbox' AND j.id_loja LIKE 'title-%' AND COALESCE(j.instalado, 0) = 0
       AND j.nota IS NULL AND j.status = 'backlog' AND COALESCE(j.oculto, 0) = 0 AND j.capa_propria IS NULL
       AND NOT EXISTS (SELECT 1 FROM sessoes s WHERE s.jogo_id = j.id)
       AND NOT EXISTS (SELECT 1 FROM notas n WHERE n.jogo_id = j.id)
       AND NOT EXISTS (SELECT 1 FROM ajustes e WHERE e.chave = 'nome_editado:' || j.id)`
  )
  apagarJogos(linhas.filter((l) => !manter.has(l.titulo)).map((l) => l.id))
}

// ---------------------------------------------------------------- conquistas

function dataDesbloqueio(v: unknown): number | null {
  if (typeof v !== 'string' || !v) return null
  const ms = Date.parse(v.replace(/(\.\d{3})\d+/, '$1'))
  return Number.isFinite(ms) && ms > Date.UTC(2000, 0, 1) ? ms : null
}

async function conquistasDeUmJogo(t: TokensXbox, jogo: { id: string; titleId: string }): Promise<number> {
  const itens: any[] = []
  let token = ''
  for (let pag = 0; pag < 20; pag++) {
    let url = `https://achievements.xboxlive.com/users/xuid(${t.xuid})/achievements?titleId=${encodeURIComponent(jogo.titleId)}&maxItems=1000`
    if (token) url += `&continuationToken=${encodeURIComponent(token)}`
    const r = await xbl(url, t, '2')
    if (r.status === 403) throw new Error('a Xbox negou o acesso às conquistas deste jogo (privacidade do perfil?)')
    const j = json(r)
    if (r.status !== 200 || !j) throw new Error(`a Xbox respondeu ${r.status} nas conquistas`)
    if (Array.isArray(j.achievements)) itens.push(...j.achievements)
    token = String(j.pagingInfo?.continuationToken ?? '')
    if (!token) break
  }

  if (itens.length === 0) {
    executar('UPDATE jogos SET tem_conquistas = 0, conq_total = 0, conq_feitas = 0, conquistas_sinc_em = ? WHERE id = ?', [Date.now(), jogo.id])
    return 0
  }
  let feitas = 0
  executar('BEGIN')
  try {
    for (const a of itens) {
      const feita = String(a.progressState ?? '').toLowerCase() === 'achieved'
      const quando = feita ? dataDesbloqueio(a.progression?.timeUnlocked) : null
      if (feita) feitas++
      const oculta = a.isSecret ? 1 : 0
      const icone = https((a.mediaAssets ?? []).find((m: any) => String(m?.type).toLowerCase() === 'icon')?.url ?? a.mediaAssets?.[0]?.url)
      let descricao = String((feita ? a.description : a.lockedDescription || a.description) ?? '').trim()
      if (!descricao && oculta) descricao = 'Conquista secreta'
      const pct = Number(a.rarity?.currentPercentage)
      const chave = String(a.id ?? a.name)
      executar(
        `INSERT INTO conquistas (jogo_id, plataforma, api_nome, nome, descricao, icone, icone_cinza, oculta, desbloqueada_em, pct)
         VALUES (?, 'xbox', ?, ?, ?, ?, NULL, ?, ?, ?)
         ON CONFLICT(jogo_id, plataforma, api_nome) DO UPDATE SET
           nome = excluded.nome, descricao = excluded.descricao, icone = excluded.icone,
           oculta = excluded.oculta, desbloqueada_em = excluded.desbloqueada_em,
           pct = COALESCE(excluded.pct, conquistas.pct)`,
        [jogo.id, chave, String(a.name ?? chave), descricao, icone, oculta, quando, Number.isFinite(pct) ? pct : null]
      )
    }
    executar('UPDATE jogos SET tem_conquistas = 1, conq_total = ?, conq_feitas = ?, conquistas_sinc_em = ? WHERE id = ?', [
      itens.length,
      feitas,
      Date.now(),
      jogo.id
    ])
    executar('COMMIT')
  } catch (e) {
    try {
      executar('ROLLBACK')
    } catch {
      /* sem transação */
    }
    throw e
  }
  return itens.length
}

export async function sincronizarConquistasXbox(
  t: TokensXbox,
  op: { jogoIds?: string[]; forcar?: boolean; aoProgresso?: (f: number, total: number) => void } = {}
): Promise<{ jogos: number; erros: string[] }> {
  type Cand = { id: string; nome: string; conq_total: number | null; conq_feitas: number | null; conquistas_sinc_em: number | null }
  let cand: Cand[]
  if (op.jogoIds && op.jogoIds.length > 0) {
    cand = consultar<Cand>(
      `SELECT id, nome, conq_total, conq_feitas, conquistas_sinc_em FROM jogos
       WHERE id IN (${op.jogoIds.map(() => '?').join(',')}) AND id IN (SELECT SUBSTR(chave, 14) FROM ajustes WHERE chave LIKE 'xbox:titleid:%')`,
      op.jogoIds
    )
  } else {
    cand = consultar<Cand>(
      `SELECT id, nome, conq_total, conq_feitas, conquistas_sinc_em FROM jogos
       WHERE possuido = 1 AND id IN (SELECT SUBSTR(chave, 14) FROM ajustes WHERE chave LIKE 'xbox:titleid:%')`
    )
  }
  const titulo = (id: string): string | null => consultar<{ valor: string }>('SELECT valor FROM ajustes WHERE chave = ?', [`xbox:titleid:${id}`])[0]?.valor ?? null
  const remoto = (id: string): { atual: number; total: number; tem?: boolean } | null => {
    const v = consultar<{ valor: string }>('SELECT valor FROM ajustes WHERE chave = ?', [`xbox:remoto:${id}`])[0]?.valor
    try {
      return v ? JSON.parse(v) : null
    } catch {
      return null
    }
  }
  const fila: { id: string; nome: string; titleId: string }[] = []
  for (const c of cand) {
    const titleId = titulo(c.id)
    if (!titleId) continue
    const rem = remoto(c.id)
    if (!op.forcar) {
      const semConquistas = rem && (rem.tem === false || (rem.tem == null && rem.total === 0 && rem.atual === 0))
      if (semConquistas && !(op.jogoIds && op.jogoIds.length)) continue // jogo sem conquistas
      // total 0 no resumo não quer dizer nada (jogos novos); aí compara só as feitas.
      const emDia = c.conquistas_sinc_em && rem && c.conq_feitas === rem.atual && (rem.total === 0 || c.conq_total === rem.total)
      if (emDia) continue
    }
    fila.push({ id: c.id, nome: c.nome, titleId })
  }

  const erros: string[] = []
  let feitos = 0
  let jogos = 0
  let prox = 0
  const trabalhador = async (): Promise<void> => {
    while (prox < fila.length) {
      const j = fila[prox++]
      try {
        await conquistasDeUmJogo(t, j)
        jogos++
      } catch (e) {
        erros.push(`${j.nome}: ${msg(e, t)}`)
      }
      feitos++
      try {
        op.aoProgresso?.(feitos, fila.length)
      } catch {
        /* callback não derruba */
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCORRENCIA, fila.length) }, trabalhador))
  return { jogos, erros }
}
