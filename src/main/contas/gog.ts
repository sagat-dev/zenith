// Conta GOG (Fase 2b): login OAuth do cliente "embed" (o mesmo do Heroic/gogdl), biblioteca e conquistas.
// SEGURANÇA: tokens, code e client_secret nunca vão para log nem mensagem de erro (tudo passa por `limpar`).
// Fontes: gogapidocs.readthedocs.io (auth), heroic-gogdl auth.py (client id/secret, refresh), gogdl api.py
// (embed.gog.com/user/data/games), Heroic library.ts (builds em content-system.gog.com, clientId vem do manifesto).
import { execFile } from 'child_process'
import { inflateSync } from 'zlib'
import { consultar, executar } from '../banco'
import { marcarNaoPossuidos } from './removidos'
import type { ComoLancar } from '../lojas/tipos'
import { idJogo } from '../lojas/tipos'

export interface TokensGog {
  accessToken: string
  refreshToken: string
  expiraEm: number
  userId: string
  nome?: string
  avatar?: string
}

const CLIENT_ID = '46899977096215655'
// Não é segredo de verdade: está embutido no cliente oficial e no gogdl/Heroic.
const CLIENT_SECRET = '9d85c43b1482497dbbce61f6e4aa173a433796eeae2ca8c5f6129f2dc4de46d9'
const REDIRECT = 'https://embed.gog.com/on_login_success?origin=client'

export const URL_LOGIN_GOG =
  `https://auth.gog.com/auth?client_id=${CLIENT_ID}&redirect_uri=${encodeURIComponent(REDIRECT)}&response_type=code&layout=client2`

const TIMEOUT_MS = 20_000
const TENTATIVAS = 2
const CONCORRENCIA = 3
let esperaMs = 800

/** Só para testes. */
export function __ajustarEsperaGog(ms: number): void {
  esperaMs = ms
}

// ---------------------------------------------------------------- utilidades

function limpar(texto: string, t?: Partial<TokensGog>): string {
  let s = texto
  for (const seg of [t?.accessToken, t?.refreshToken, CLIENT_SECRET]) {
    if (seg) for (const f of new Set([seg, encodeURIComponent(seg)])) s = s.split(f).join('***')
  }
  s = s.replace(/\b(code|access_token|refresh_token|client_secret)=[^\s&"']*/gi, '$1=***')
  return s.replace(/(https?:\/\/[^\s?"'<>)]+)\?[^\s"'<>)]*/g, '$1')
}

function msg(e: unknown, t?: Partial<TokensGog>): string {
  if (e instanceof Error) return e.name === 'AbortError' ? 'Tempo esgotado ao falar com a GOG' : limpar(e.message, t)
  return limpar(String(e), t)
}

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Resp {
  status: number
  corpo: Buffer
}

/** GET com timeout de 20 s e 2 tentativas (rede/5xx/429). 4xx volta para quem chamou decidir. */
async function pegar(url: string, token?: string, t?: Partial<TokensGog>): Promise<Resp> {
  const nomeCurto = limpar(url)
  let ultimo = ''
  for (let i = 0; i < TENTATIVAS; i++) {
    if (i > 0) await dormir(esperaMs * 2 ** (i - 1))
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
    try {
      const headers: Record<string, string> = { Accept: 'application/json', 'User-Agent': 'Zenith/1.0' }
      if (token) headers.Authorization = `Bearer ${token}`
      const res = await fetch(url, { signal: ctl.signal, headers })
      if (res.status >= 500 || res.status === 429) {
        ultimo = `GOG respondeu ${res.status} em ${nomeCurto}`
        continue
      }
      return { status: res.status, corpo: Buffer.from(await res.arrayBuffer()) }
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
    return JSON.parse(r.corpo.toString('utf8'))
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- login

/** Extrai o `code` do redirect final do login. null se a URL não for a de sucesso do login. */
export function codigoDaUrlGog(url: string): string | null {
  try {
    const u = new URL(url)
    if (u.hostname !== 'embed.gog.com' || !u.pathname.startsWith('/on_login_success')) return null
    return u.searchParams.get('code') || null
  } catch {
    return null
  }
}

function tokensDaResposta(j: any, antigo?: TokensGog): TokensGog {
  if (!j?.access_token || !j?.refresh_token) throw new Error('A GOG não devolveu os tokens esperados')
  return {
    accessToken: String(j.access_token),
    refreshToken: String(j.refresh_token),
    expiraEm: Date.now() + Number(j.expires_in ?? 3600) * 1000,
    userId: String(j.user_id ?? antigo?.userId ?? ''),
    nome: antigo?.nome,
    avatar: antigo?.avatar
  }
}

async function pedirToken(extra: Record<string, string>, antigo?: TokensGog): Promise<TokensGog> {
  const qs = new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...extra })
  const r = await pegar(`https://auth.gog.com/token?${qs.toString()}`, undefined, antigo)
  const j = json(r)
  if (r.status !== 200) {
    throw new Error(
      r.status === 400 || r.status === 401
        ? 'A GOG recusou o login (código ou sessão expirados): entre de novo'
        : `A GOG respondeu ${r.status} no login`
    )
  }
  return tokensDaResposta(j, antigo)
}

async function completarPerfil(t: TokensGog): Promise<TokensGog> {
  try {
    const r = await pegar('https://embed.gog.com/userData.json', t.accessToken, t)
    const j = r.status === 200 ? json(r) : null
    if (j) {
      const nome = j.username ?? j.email
      let avatar: string | undefined = typeof j.avatar === 'string' ? j.avatar : undefined
      if (!avatar && j.avatars) avatar = j.avatars.large ?? j.avatars.medium ?? j.avatars.small
      if (nome) t.nome = String(nome)
      if (avatar) t.avatar = avatar.startsWith('//') ? `https:${avatar}` : avatar
      if (!t.userId && j.userId) t.userId = String(j.userId)
    }
  } catch {
    /* perfil é opcional */
  }
  return t
}

export async function trocarCodigoGog(codigo: string): Promise<TokensGog> {
  const t = await pedirToken({ grant_type: 'authorization_code', code: codigo, redirect_uri: REDIRECT })
  return completarPerfil(t)
}

export async function renovarGog(t: TokensGog): Promise<TokensGog> {
  const n = await pedirToken({ grant_type: 'refresh_token', refresh_token: t.refreshToken }, t)
  return n
}

async function tokenValido(t: TokensGog): Promise<TokensGog> {
  return t.expiraEm - Date.now() < 60_000 ? renovarGog(t) : t
}

// ---------------------------------------------------------------- instalar

function galaxyInstalado(): Promise<boolean> {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(false)
    execFile(
      'reg',
      ['query', 'HKLM\\SOFTWARE\\WOW6432Node\\GOG.com\\GalaxyClient\\paths', '/v', 'client'],
      { timeout: 5000, windowsHide: true },
      (err, out) => resolve(!err && /client\s+REG_SZ\s+\S/i.test(String(out)))
    )
  })
}

// ---------------------------------------------------------------- biblioteca

interface Produto {
  id: string
  titulo: string
}

async function listarProdutos(t: TokensGog): Promise<Produto[]> {
  const out = new Map<string, Produto>()
  let total = 1
  for (let pag = 1; pag <= total && pag <= 200; pag++) {
    const r = await pegar(`https://embed.gog.com/account/getFilteredProducts?mediaType=1&page=${pag}`, t.accessToken, t)
    if (r.status === 401 || r.status === 403) throw new Error('A GOG negou o acesso à biblioteca: entre de novo')
    const j = json(r)
    if (r.status !== 200 || !j || !Array.isArray(j.products)) throw new Error(`A GOG respondeu ${r.status} na biblioteca`)
    total = Number(j.totalPages ?? 1) || 1
    for (const p of j.products) {
      if (p?.isGame === false || p?.id == null) continue // só jogos (sem filmes/extras)
      const id = String(p.id)
      out.set(id, { id, titulo: String(p.title ?? '').trim() })
    }
  }
  return [...out.values()]
}

export async function sincronizarBibliotecaGog(t0: TokensGog): Promise<{ possuidos: number; novos: number }> {
  const t = await tokenValido(t0)
  const produtos = await listarProdutos(t)
  const galaxy = await galaxyInstalado()
  const agora = Date.now()
  let novos = 0
  executar('BEGIN')
  try {
    for (const p of produtos) {
      const id = idJogo('gog', p.id)
      const uri = galaxy ? `goggalaxy://openGameView/${p.id}` : 'https://www.gog.com/account'
      const instalar = JSON.stringify({ tipo: 'uri', uri } satisfies ComoLancar)
      const existe = consultar<{ id: string }>('SELECT id FROM jogos WHERE id = ?', [id]).length > 0
      if (!existe) {
        executar(
          `INSERT INTO jogos (id, loja, id_loja, nome, instalado, possuido, instalar, status, criado_em, visto_em)
           VALUES (?, 'gog', ?, ?, 0, 1, ?, 'backlog', ?, ?)`,
          [id, p.id, p.titulo || `GOG ${p.id}`, instalar, agora, agora]
        )
        novos++
      } else {
        // Nunca mexe em instalado, pasta, lancar, status, nota, oculto.
        executar(
          `UPDATE jogos SET possuido = 1, instalar = ?,
             nome = CASE WHEN nome IS NULL OR TRIM(nome) = '' THEN ? ELSE nome END
           WHERE id = ?`,
          [instalar, p.titulo || `GOG ${p.id}`, id]
        )
      }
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
  marcarNaoPossuidos('gog', new Set(produtos.map((p) => idJogo('gog', p.id))))
  return { possuidos: produtos.length, novos }
}

// ---------------------------------------------------------------- conquistas
// Endpoint (gogapidocs + Achievement-Watcher/achievist/Gog-Achi-Unlocker):
//   GET https://gameplay.gog.com/clients/{clientId do jogo}/users/{userId}/achievements   (Bearer do usuário; leitura não pede segredo do jogo)
// O clientId do jogo vem do manifesto da build (Heroic: clientIdFromManifest). Se o manifesto não tiver, tenta o próprio productId.
// NÃO foi validado com conta real (sem login neste ambiente).

const TTL_NEGATIVO_GOG_MS = 7 * 24 * 3600 * 1000
const RESINC_COM_CONQ_MS = 24 * 3600 * 1000

/** Pula jogos conferidos há pouco: 24 h para quem tem conquistas, 7 dias para quem não tem. `forcar` ignora. Puro. */
export function precisaResincGog(j: { conquistas_sinc_em: number | null; tem_conquistas: number | null }, forcar: boolean, agora = Date.now()): boolean {
  if (forcar || !j.conquistas_sinc_em) return true
  const limite = j.tem_conquistas === 0 ? TTL_NEGATIVO_GOG_MS : RESINC_COM_CONQ_MS
  return agora - j.conquistas_sinc_em >= limite
}

async function clientIdDoJogo(t: TokensGog, productId: string): Promise<string> {
  const chave = `gog:clientid:${productId}`
  const guardado = consultar<{ valor: string }>('SELECT valor FROM ajustes WHERE chave = ?', [chave])[0]?.valor
  if (guardado) return guardado
  // Sem clientId no manifesto (ou o manifesto falhou) há pouco: usa o productId sem refazer as 2 consultas por 7 dias.
  const chaveFalha = `gog:clientid_falha:${productId}`
  const falhaEm = Number(consultar<{ valor: string }>('SELECT valor FROM ajustes WHERE chave = ?', [chaveFalha])[0]?.valor)
  if (falhaEm && Date.now() - falhaEm < TTL_NEGATIVO_GOG_MS) return productId
  let achado = ''
  try {
    const rb = await pegar(`https://content-system.gog.com/products/${productId}/os/windows/builds?generation=2`, t.accessToken, t)
    const item = rb.status === 200 ? (json(rb)?.items ?? [])[0] : null
    if (item?.link) {
      const rm = await pegar(String(item.link), undefined, t)
      if (rm.status === 200) {
        let m: any = null
        try {
          m = JSON.parse(inflateSync(rm.corpo).toString('utf8'))
        } catch {
          m = json(rm)
        }
        if (m?.clientId) achado = String(m.clientId)
      }
    }
  } catch {
    /* cai no productId */
  }
  const final = achado || productId
  if (achado) executar('INSERT OR REPLACE INTO ajustes (chave, valor) VALUES (?, ?)', [chave, final])
  else executar('INSERT OR REPLACE INTO ajustes (chave, valor) VALUES (?, ?)', [chaveFalha, String(Date.now())])
  return final
}

async function conquistasDeUmJogo(t: TokensGog, jogo: { id: string; id_loja: string }): Promise<number> {
  const semConq = (): number => {
    executar('UPDATE jogos SET tem_conquistas = 0, conq_total = 0, conq_feitas = 0, conquistas_sinc_em = ? WHERE id = ?', [Date.now(), jogo.id])
    return 0
  }
  const clientId = await clientIdDoJogo(t, jogo.id_loja)
  const r = await pegar(`https://gameplay.gog.com/clients/${clientId}/users/${t.userId}/achievements`, t.accessToken, t)
  if (r.status === 404) return semConq()
  if (r.status === 401 || r.status === 403) throw new Error('a GOG negou o acesso às conquistas deste jogo')
  const j = json(r)
  if (r.status !== 200 || !j) throw new Error(`a GOG respondeu ${r.status} nas conquistas`)
  const itens: any[] = Array.isArray(j.items) ? j.items : []
  if (itens.length === 0) return semConq()

  let feitas = 0
  executar('BEGIN')
  try {
    for (const a of itens) {
      const em = a.date_unlocked ? Date.parse(String(a.date_unlocked)) : NaN
      const quando = Number.isFinite(em) ? em : null
      if (quando) feitas++
      const chave = String(a.achievement_key ?? a.achievement_id)
      executar(
        `INSERT INTO conquistas (jogo_id, plataforma, api_nome, nome, descricao, icone, icone_cinza, oculta, desbloqueada_em, pct)
         VALUES (?, 'gog', ?, ?, ?, ?, ?, ?, ?, NULL)
         ON CONFLICT(jogo_id, plataforma, api_nome) DO UPDATE SET
           nome = excluded.nome, descricao = excluded.descricao, icone = excluded.icone, icone_cinza = excluded.icone_cinza,
           oculta = excluded.oculta, desbloqueada_em = excluded.desbloqueada_em`,
        [
          jogo.id,
          chave,
          String(a.name ?? chave),
          String(a.description ?? ''),
          a.image_url_unlocked ?? null,
          a.image_url_locked ?? null,
          a.visible === false ? 1 : 0,
          quando
        ]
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

export async function sincronizarConquistasGog(
  t0: TokensGog,
  op: { jogoIds?: string[]; forcar?: boolean; aoProgresso?: (f: number, total: number) => void } = {}
): Promise<{ suportado: boolean; jogos: number; erros: string[] }> {
  const t = await tokenValido(t0)
  type Cand = { id: string; id_loja: string; nome: string; conquistas_sinc_em: number | null; tem_conquistas: number | null }
  let cand: Cand[]
  if (op.jogoIds && op.jogoIds.length > 0) {
    cand = consultar(
      `SELECT id, id_loja, nome, conquistas_sinc_em, tem_conquistas FROM jogos WHERE loja = 'gog' AND id IN (${op.jogoIds.map(() => '?').join(',')})`,
      op.jogoIds
    )
  } else {
    cand = consultar(`SELECT id, id_loja, nome, conquistas_sinc_em, tem_conquistas FROM jogos WHERE loja = 'gog' AND possuido = 1`)
  }
  cand = cand.filter((j) => precisaResincGog(j, !!op.forcar))
  const erros: string[] = []
  let feitos = 0
  let jogos = 0
  let prox = 0
  const trabalhador = async (): Promise<void> => {
    while (prox < cand.length) {
      const j = cand[prox++]
      try {
        await conquistasDeUmJogo(t, j)
        jogos++
      } catch (e) {
        erros.push(`${j.nome}: ${msg(e, t)}`)
      }
      feitos++
      try {
        op.aoProgresso?.(feitos, cand.length)
      } catch {
        /* callback não derruba */
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCORRENCIA, cand.length) }, trabalhador))
  return { suportado: true, jogos, erros }
}
