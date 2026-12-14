// Levar conquistas de outra loja para a Steam: só PREPARA o pareamento (a interface confirma par a par).
// Nada aqui envia nada para a Steam.
import { consultar, executar } from './banco'
import { fetchComTimeout } from './rede'
import { buscarAppId } from './arte'
import { credSteam } from './contas/gestor'

import type { ConquistaSteamAlvo, OrigemConq, Par, Pareamento } from '../compartilhado/tipos'
export type { ConquistaSteamAlvo, OrigemConq, Par, Pareamento }

const LIMIAR = 0.6
const CACHE_MS = 10 * 60 * 1000
const BASE = 'https://api.steampowered.com'

// ---------------------------------------------------------------- checklist manual

export function salvarChecklist(jogoId: string, apiNomesSteam: string[]): void {
  executar('DELETE FROM checklist_steam WHERE jogo_id = ?', [jogoId])
  for (const n of new Set(apiNomesSteam)) executar('INSERT OR IGNORE INTO checklist_steam (jogo_id, api_nome) VALUES (?, ?)', [jogoId, n])
}

export function lerChecklist(jogoId: string): string[] {
  return consultar<{ api_nome: string }>('SELECT api_nome FROM checklist_steam WHERE jogo_id = ?', [jogoId]).map((r) => r.api_nome)
}

// ---------------------------------------------------------------- texto

export function normalizar(s: string): string {
  return (s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[™®©]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

const VAZIAS = new Set(['a', 'o', 'e', 'de', 'do', 'da', 'the', 'of', 'an', 'to', 'and', 'in', 'um', 'uma'])
function tokens(s: string): Set<string> {
  return new Set(normalizar(s).split(' ').filter((t) => t && !VAZIAS.has(t)))
}

/** 1 = igual; senão Dice por tokens (0..0.95). */
export function similaridade(a: string, b: string): number {
  const na = normalizar(a)
  const nb = normalizar(b)
  if (!na || !nb) return 0
  if (na === nb) return 1
  const ta = tokens(a)
  const tb = tokens(b)
  if (ta.size === 0 || tb.size === 0) return 0
  let comuns = 0
  for (const t of ta) if (tb.has(t)) comuns++
  return Math.min(0.95, (2 * comuns) / (ta.size + tb.size))
}

// ---------------------------------------------------------------- schema da Steam

interface Schema {
  apiNome: string
  nomePt: string
  nomeEn: string
  descPt: string
  descEn: string
  icone?: string
  oculta: boolean
  pct?: number
}
const cacheSchema = new Map<number, { em: number; dados: Schema[] }>()
/** Só para testes. */
export function __limparCacheLevar(): void {
  cacheSchema.clear()
}

async function pegar(url: string): Promise<any | null> {
  try {
    const r = await fetchComTimeout(url, { headers: { Accept: 'application/json' } })
    if (!r.ok) return null
    return await r.json()
  } catch {
    return null
  }
}

async function carregarSchema(appId: number, chave: string): Promise<Schema[]> {
  const c = cacheSchema.get(appId)
  if (c && Date.now() - c.em < CACHE_MS) return c.dados
  const url = (l: string) => `${BASE}/ISteamUserStats/GetSchemaForGame/v2/?key=${encodeURIComponent(chave)}&appid=${appId}&l=${l}`
  const [pt, en, glob] = await Promise.all([
    pegar(url('brazilian')),
    pegar(url('english')),
    pegar(`${BASE}/ISteamUserStats/GetGlobalAchievementPercentagesForApp/v2/?gameid=${appId}`)
  ])
  const lista = (j: any): any[] => j?.game?.availableGameStats?.achievements ?? []
  const lpt = lista(pt)
  const len = lista(en)
  if (lpt.length === 0 && len.length === 0) {
    if (pt === null && en === null) throw new Error('Não consegui ler as conquistas da Steam agora')
    return []
  }
  const porNomeEn = new Map<string, any>(len.map((a) => [String(a.name), a]))
  const porNomePt = new Map<string, any>(lpt.map((a) => [String(a.name), a]))
  const pcts = new Map<string, number>()
  for (const a of glob?.achievementpercentages?.achievements ?? []) {
    const p = Number(a.percent)
    if (Number.isFinite(p)) pcts.set(String(a.name), p)
  }
  const ids = new Set<string>([...porNomePt.keys(), ...porNomeEn.keys()])
  const dados: Schema[] = [...ids].map((id) => {
    const p = porNomePt.get(id)
    const e = porNomeEn.get(id)
    const base = p ?? e
    return {
      apiNome: id,
      nomePt: String(p?.displayName ?? e?.displayName ?? id),
      nomeEn: String(e?.displayName ?? p?.displayName ?? id),
      descPt: String(p?.description ?? ''),
      descEn: String(e?.description ?? ''),
      icone: base?.icon || undefined,
      oculta: Number(base?.hidden) === 1,
      pct: pcts.get(id)
    }
  })
  cacheSchema.set(appId, { em: Date.now(), dados })
  return dados
}

// ---------------------------------------------------------------- pareamento

interface JogoLinha {
  id: string
  loja: string
  nome: string
  steam_app_id: number | null
  arte_app_id: number | null
}

function vazio(jogoId: string, extra: Partial<Pareamento> = {}): Pareamento {
  return { jogoId, steamAppId: null, temNaSteam: false, origem: 'loja', pares: [], semPar: [], totalSteam: 0, todasSteam: [], ...extra }
}

function melhorPar(o: OrigemConq, s: Schema): { conf: number; motivo: 'nome' | 'descricao' } | null {
  const nome = Math.max(similaridade(o.nome, s.nomePt), similaridade(o.nome, s.nomeEn))
  if (nome >= LIMIAR) return { conf: nome, motivo: 'nome' }
  const desc = Math.max(
    s.descPt ? similaridade(o.descricao, s.descPt) : 0,
    s.descEn ? similaridade(o.descricao, s.descEn) : 0
  )
  if (desc >= LIMIAR) return { conf: Math.round(desc * 0.9 * 1000) / 1000, motivo: 'descricao' }
  return null
}

export async function prepararPareamento(jogoId: string): Promise<Pareamento> {
  const jogo = consultar<JogoLinha>('SELECT id, loja, nome, steam_app_id, arte_app_id FROM jogos WHERE id = ?', [jogoId])[0]
  if (!jogo) throw new Error('Jogo não encontrado')
  if (jogo.loja === 'steam') return vazio(jogoId, { steamAppId: jogo.steam_app_id, temNaSteam: true })

  let appId = jogo.steam_app_id ?? jogo.arte_app_id ?? null
  if (!appId) {
    try {
      appId = await buscarAppId(jogo.nome)
    } catch {
      appId = null
    }
    if (appId) executar('UPDATE jogos SET arte_app_id = ? WHERE id = ?', [appId, jogoId])
  }
  if (!appId) return vazio(jogoId)

  const linhaSteam = consultar<{ id: string }>(
    "SELECT id FROM jogos WHERE loja = 'steam' AND steam_app_id = ? AND possuido = 1",
    [appId]
  )[0]
  const temNaSteam = !!linhaSteam

  const cred = credSteam()
  if (!cred) throw new Error('Conecte a conta Steam primeiro')
  const schema = await carregarSchema(appId, cred.chave)

  const jaTem = new Set<string>()
  if (linhaSteam) {
    for (const r of consultar<{ api_nome: string }>(
      "SELECT api_nome FROM conquistas WHERE jogo_id = ? AND plataforma = 'steam' AND desbloqueada_em IS NOT NULL",
      [linhaSteam.id]
    ))
      jaTem.add(r.api_nome)
  }
  const alvo = (s: Schema): ConquistaSteamAlvo => ({
    apiNome: s.apiNome,
    nome: s.nomePt,
    descricao: s.descPt || s.descEn,
    icone: s.icone,
    oculta: s.oculta,
    pct: s.pct,
    jaTem: jaTem.has(s.apiNome)
  })
  const base = { steamAppId: appId, temNaSteam, totalSteam: schema.length, todasSteam: schema.map(alvo) }

  const origens: OrigemConq[] = consultar<any>(
    "SELECT plataforma, api_nome, nome, descricao, desbloqueada_em FROM conquistas WHERE jogo_id = ? AND plataforma != 'steam' AND desbloqueada_em IS NOT NULL",
    [jogoId]
  ).map((r) => ({
    plataforma: r.plataforma,
    apiNome: r.api_nome,
    nome: r.nome,
    descricao: r.descricao ?? '',
    desbloqueadaEm: r.desbloqueada_em ?? undefined
  }))

  if (origens.length === 0) {
    const lista = new Set(lerChecklist(jogoId))
    const pares: Par[] = schema.filter((s) => lista.has(s.apiNome)).map((s) => ({ origem: null, steam: alvo(s), confianca: 1, motivo: 'manual' }))
    return vazio(jogoId, { ...base, origem: 'manual', pares })
  }

  const cands: { oi: number; si: number; conf: number; motivo: 'nome' | 'descricao' }[] = []
  origens.forEach((o, oi) =>
    schema.forEach((s, si) => {
      const m = melhorPar(o, s)
      if (m) cands.push({ oi, si, conf: m.conf, motivo: m.motivo })
    })
  )
  cands.sort((a, b) => b.conf - a.conf || a.oi - b.oi || a.si - b.si)
  const usadoO = new Set<number>()
  const usadoS = new Set<number>()
  const pares: Par[] = []
  for (const c of cands) {
    if (usadoO.has(c.oi) || usadoS.has(c.si)) continue
    usadoO.add(c.oi)
    usadoS.add(c.si)
    pares.push({ origem: origens[c.oi], steam: alvo(schema[c.si]), confianca: c.conf, motivo: c.motivo })
  }
  const semPar = origens.filter((_, i) => !usadoO.has(i))
  return vazio(jogoId, { ...base, origem: 'loja', pares, semPar })
}
