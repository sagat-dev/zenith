// Conta Steam (Fase 2): biblioteca da conta e conquistas pela Steam Web API (oficial, com chave).
// SEGURANÇA: a chave nunca vai para log, mensagem de erro ou arquivo. Toda mensagem passa por `limpar`.
import { consultar, executar } from '../banco'
import { marcarNaoPossuidos } from './removidos'
import type { ComoLancar } from '../lojas/tipos'

export interface CredSteam {
  chave: string
  steamId: string
}

const BASE = 'https://api.steampowered.com'
const TIMEOUT_MS = 15_000
const TENTATIVAS_EXTRAS = 2
const CONCORRENCIA = 4

let esperaBaseMs = 600
/** Só para testes: muda a espera base entre tentativas (cresce 2x a cada nova tentativa). */
export function __ajustarEsperaSteam(ms: number): void {
  esperaBaseMs = ms
}

// ---------------------------------------------------------------- utilidades

/** Tira a chave e query strings de qualquer texto que vá virar mensagem. */
function limpar(texto: string, chave: string): string {
  let t = texto
  if (chave) {
    for (const forma of new Set([chave, encodeURIComponent(chave)])) t = t.split(forma).join('***')
  }
  t = t.replace(/\bkey=[^\s&"']*/gi, 'key=***')
  return t.replace(/(https?:\/\/[^\s?"'<>)]+)\?[^\s"'<>)]*/g, '$1')
}

function mensagemErro(e: unknown, chave: string): string {
  if (e instanceof Error) {
    if (e.name === 'AbortError') return 'Tempo esgotado ao falar com a Steam'
    return limpar(e.message, chave)
  }
  return limpar(String(e), chave)
}

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

interface Resposta {
  status: number
  json: any
}

/**
 * GET na API. Retenta (rede/5xx/429). Para 4xx devolve status + corpo (quem chama decide);
 * após esgotar as tentativas em erro de rede/5xx/429 lança Error sem a chave.
 */
async function chamar(caminho: string, params: Record<string, string | number>, chave: string): Promise<Resposta> {
  const qs = new URLSearchParams()
  for (const [k, v] of Object.entries(params)) qs.set(k, String(v))
  const url = `${BASE}/${caminho}/?${qs.toString()}`
  let ultimoErro = ''
  for (let tentativa = 0; tentativa <= TENTATIVAS_EXTRAS; tentativa++) {
    if (tentativa > 0) await dormir(esperaBaseMs * 2 ** (tentativa - 1))
    const ctl = new AbortController()
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS)
    try {
      const res = await fetch(url, { signal: ctl.signal, headers: { Accept: 'application/json' } })
      if (res.status >= 500 || res.status === 429) {
        ultimoErro = `Steam respondeu ${res.status} em ${caminho}`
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
      ultimoErro = `Falha de rede em ${caminho}: ${mensagemErro(e, chave)}`
    } finally {
      clearTimeout(timer)
    }
  }
  throw new Error(limpar(ultimoErro, chave))
}

function erroHttp(status: number, caminho: string): Error {
  if (status === 401 || status === 403) return new Error(`Steam negou o acesso (${status}) em ${caminho}: chave inválida ou perfil privado`)
  return new Error(`Steam respondeu ${status} em ${caminho}`)
}

// ---------------------------------------------------------------- validar

export async function validarCredSteam(c: CredSteam): Promise<{ ok: boolean; nomePerfil?: string; avatar?: string; erro?: string }> {
  try {
    const caminho = 'ISteamUser/GetPlayerSummaries/v2'
    const r = await chamar(caminho, { key: c.chave, steamids: c.steamId }, c.chave)
    if (r.status === 403 || r.status === 401) return { ok: false, erro: 'Chave inválida' }
    if (r.status !== 200) return { ok: false, erro: limpar(erroHttp(r.status, caminho).message, c.chave) }
    const jogador = r.json?.response?.players?.[0]
    if (!jogador) return { ok: false, erro: 'SteamID não encontrado' }
    return { ok: true, nomePerfil: jogador.personaname, avatar: jogador.avatarfull }
  } catch (e) {
    return { ok: false, erro: mensagemErro(e, c.chave) }
  }
}

// ---------------------------------------------------------------- biblioteca

export async function sincronizarBibliotecaSteam(c: CredSteam): Promise<{ possuidos: number; novos: number }> {
  const caminho = 'IPlayerService/GetOwnedGames/v1'
  const r = await chamar(
    caminho,
    { key: c.chave, steamid: c.steamId, include_appinfo: 1, include_played_free_games: 1, format: 'json' },
    c.chave
  )
  if (r.status !== 200) throw new Error(limpar(erroHttp(r.status, caminho).message, c.chave))
  const jogos: any[] | undefined = r.json?.response?.games
  if (!Array.isArray(jogos)) {
    throw new Error('A Steam não devolveu jogos: a lista de jogos do perfil provavelmente está privada (ou a conta está vazia)')
  }

  const agora = Date.now()
  let novos = 0
  const vistosIds = new Set<string>()
  executar('BEGIN')
  try {
    for (const g of jogos) {
      const appid = Number(g.appid)
      if (!Number.isFinite(appid)) continue
      const id = `steam:${appid}`
      vistosIds.add(id)
      const nome = String(g.name ?? '').trim()
      const minutos = Number(g.playtime_forever ?? 0)
      const ultima = Number(g.rtime_last_played ?? 0) > 0 ? Number(g.rtime_last_played) * 1000 : null
      const instalar = JSON.stringify({ tipo: 'uri', uri: `steam://install/${appid}` } satisfies ComoLancar)
      const temConq = g.has_community_visible_stats ? 1 : 0

      const existe = consultar<{ id: string }>('SELECT id FROM jogos WHERE id = ?', [id]).length > 0
      if (!existe) {
        const lancar = JSON.stringify({ tipo: 'uri', uri: `steam://rungameid/${appid}` } satisfies ComoLancar)
        const status = Number(g.playtime_2weeks ?? 0) > 0 ? 'jogando' : 'backlog'
        executar(
          `INSERT INTO jogos (id, loja, id_loja, nome, instalado, possuido, steam_app_id, minutos_loja, ultima_vez,
                              lancar, instalar, tem_conquistas, status, criado_em, visto_em)
           VALUES (?, 'steam', ?, ?, 0, 1, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [id, String(appid), nome || `Steam ${appid}`, appid, minutos, ultima, lancar, instalar, temConq, status, agora, agora]
        )
        novos++
      } else {
        // Nunca mexe em instalado, pasta, status, nota, oculto.
        // tem_conquistas: depois que as conquistas já foram sincronizadas, quem manda é o resultado real (não o palpite da lista).
        executar(
          `UPDATE jogos SET
             possuido = 1,
             minutos_loja = ?,
             ultima_vez = CASE WHEN ? IS NULL THEN ultima_vez ELSE MAX(COALESCE(ultima_vez, 0), ?) END,
             instalar = ?,
             steam_app_id = COALESCE(steam_app_id, ?),
             tem_conquistas = CASE WHEN conquistas_sinc_em IS NOT NULL AND tem_conquistas IS NOT NULL THEN tem_conquistas ELSE ? END,
             nome = CASE WHEN nome IS NULL OR TRIM(nome) = '' THEN ? ELSE nome END
           WHERE id = ?`,
          [minutos, ultima, ultima, instalar, appid, temConq, nome || `Steam ${appid}`, id]
        )
      }
    }
    executar('COMMIT')
  } catch (e) {
    try {
      executar('ROLLBACK')
    } catch {
      /* já sem transação */
    }
    throw new Error(mensagemErro(e, c.chave))
  }
  marcarNaoPossuidos('steam', vistosIds)
  return { possuidos: jogos.length, novos }
}

// ---------------------------------------------------------------- conquistas

interface JogoConq {
  id: string
  id_loja: string
  nome: string
}

interface ConqLinha {
  apiNome: string
  nome: string
  descricao: string
  icone: string | null
  iconeCinza: string | null
  oculta: number
  feita: boolean
  em: number | null
  pct: number | null
}

/** Sincroniza um jogo. Devolve quantas conquistas gravou. Lança Error em falha. */
async function sincronizarUmJogo(c: CredSteam, jogo: JogoConq): Promise<number> {
  const appid = jogo.id_loja
  const semConquistas = (): number => {
    executar('UPDATE jogos SET tem_conquistas = 0, conq_total = 0, conq_feitas = 0, conquistas_sinc_em = ? WHERE id = ?', [Date.now(), jogo.id])
    return 0
  }

  // 1) Schema (nomes, descrições, ícones)
  const cSchema = 'ISteamUserStats/GetSchemaForGame/v2'
  const rs = await chamar(cSchema, { key: c.chave, appid, l: 'brazilian' }, c.chave)
  if (rs.status !== 200) throw erroHttp(rs.status, cSchema)
  const schema: any[] = rs.json?.game?.availableGameStats?.achievements ?? []
  if (!Array.isArray(schema) || schema.length === 0) return semConquistas()

  // 2) Progresso do jogador
  const cPlayer = 'ISteamUserStats/GetPlayerAchievements/v1'
  const rp = await chamar(cPlayer, { key: c.chave, steamid: c.steamId, appid, l: 'brazilian' }, c.chave)
  const ps = rp.json?.playerstats
  if (rp.status !== 200 || ps?.success === false) {
    const msg = String(ps?.error ?? '')
    if (/no stats/i.test(msg)) return semConquistas()
    if (/not public|private/i.test(msg) || rp.status === 403) throw new Error('perfil ou detalhes do jogo estão privados na Steam')
    throw new Error(msg ? limpar(msg, c.chave) : erroHttp(rp.status, cPlayer).message)
  }
  const doJogador = new Map<string, any>()
  for (const a of ps?.achievements ?? []) doJogador.set(String(a.apiname), a)

  // 3) % global (sem chave; se falhar, segue sem pct)
  const pcts = new Map<string, number>()
  try {
    const rg = await chamar('ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2', { gameid: appid }, c.chave)
    if (rg.status === 200) {
      for (const a of rg.json?.achievementpercentages?.achievements ?? []) {
        const p = Number(a.percent)
        if (Number.isFinite(p)) pcts.set(String(a.name), p)
      }
    }
  } catch {
    /* pct fica nulo */
  }

  const linhas: ConqLinha[] = schema.map((s) => {
    const p = doJogador.get(String(s.name))
    const oculta = Number(s.hidden) === 1 ? 1 : 0
    let descricao = String(s.description ?? p?.description ?? '').trim()
    if (!descricao && oculta) descricao = 'Conquista secreta'
    const feita = p && Number(p.achieved) === 1
    return {
      apiNome: String(s.name),
      nome: String(s.displayName ?? p?.name ?? s.name),
      descricao,
      icone: s.icon ?? null,
      iconeCinza: s.icongray ?? null,
      oculta,
      feita: !!feita,
      em: feita ? Number(p.unlocktime ?? 0) * 1000 || null : null,
      pct: pcts.get(String(s.name)) ?? null
    }
  })

  const feitas = linhas.filter((l) => l.feita).length
  executar('BEGIN')
  try {
    for (const l of linhas) {
      executar(
        `INSERT INTO conquistas (jogo_id, plataforma, api_nome, nome, descricao, icone, icone_cinza, oculta, desbloqueada_em, pct)
         VALUES (?, 'steam', ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(jogo_id, plataforma, api_nome) DO UPDATE SET
           nome = excluded.nome, descricao = excluded.descricao, icone = excluded.icone, icone_cinza = excluded.icone_cinza,
           oculta = excluded.oculta, desbloqueada_em = excluded.desbloqueada_em,
           pct = COALESCE(excluded.pct, conquistas.pct)`,
        [jogo.id, l.apiNome, l.nome, l.descricao, l.icone, l.iconeCinza, l.oculta, l.em, l.pct]
      )
    }
    executar('UPDATE jogos SET tem_conquistas = 1, conq_total = ?, conq_feitas = ?, conquistas_sinc_em = ? WHERE id = ?', [
      linhas.length,
      feitas,
      Date.now(),
      jogo.id
    ])
    executar('COMMIT')
  } catch (e) {
    try {
      executar('ROLLBACK')
    } catch {
      /* já sem transação */
    }
    throw e
  }
  return linhas.length
}

export async function sincronizarConquistasSteam(
  c: CredSteam,
  op: { jogoIds?: string[]; forcar?: boolean; aoProgresso?: (feitos: number, total: number) => void } = {}
): Promise<{ jogos: number; conquistas: number; erros: string[] }> {
  let candidatos: (JogoConq & { ultima_vez: number | null; conquistas_sinc_em: number | null })[]
  if (op.jogoIds && op.jogoIds.length > 0) {
    const marcas = op.jogoIds.map(() => '?').join(',')
    candidatos = consultar(
      `SELECT id, id_loja, nome, ultima_vez, conquistas_sinc_em FROM jogos WHERE loja = 'steam' AND id IN (${marcas})`,
      op.jogoIds
    )
  } else {
    candidatos = consultar(
      `SELECT id, id_loja, nome, ultima_vez, conquistas_sinc_em FROM jogos WHERE loja = 'steam' AND tem_conquistas = 1`
    )
  }
  if (!op.forcar) {
    candidatos = candidatos.filter((j) => !(j.conquistas_sinc_em && (j.ultima_vez ?? 0) <= j.conquistas_sinc_em))
  }

  const total = candidatos.length
  const erros: string[] = []
  let feitos = 0
  let jogos = 0
  let conquistas = 0
  let proximo = 0

  const trabalhador = async (): Promise<void> => {
    while (proximo < candidatos.length) {
      const jogo = candidatos[proximo++]
      try {
        conquistas += await sincronizarUmJogo(c, jogo)
        jogos++
      } catch (e) {
        erros.push(`${jogo.nome}: ${mensagemErro(e, c.chave)}`)
      }
      feitos++
      try {
        op.aoProgresso?.(feitos, total)
      } catch {
        /* callback do chamador não derruba a sincronização */
      }
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCORRENCIA, total) }, trabalhador))
  return { jogos, conquistas, erros }
}
