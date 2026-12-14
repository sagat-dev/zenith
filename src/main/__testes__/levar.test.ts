import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('../contas/gestor', () => ({ credSteam: () => ({ chave: 'K', steamId: '1' }) }))
vi.mock('../arte', () => ({ buscarAppId: vi.fn(async () => null) }))

import { abrirBanco, consultar, executar } from '../banco'
import { buscarAppId } from '../arte'
import { __limparCacheLevar, lerChecklist, prepararPareamento, salvarChecklist } from '../levar'

const json = (c: unknown): Response => new Response(JSON.stringify(c), { status: 200 })
const ach = (name: string, displayName: string, description: string) => ({ name, displayName, description, hidden: 0, icon: `i/${name}.jpg` })
const PT = [ach('A1', 'Primeiro Sangue', 'Derrote um inimigo'), ach('A2', 'Caçador de Tesouros', 'Encontre todos os baús'), ach('A3', 'Lenda', 'Termine o jogo no difícil')]
const EN = [ach('A1', 'First Blood', 'Defeat an enemy'), ach('A2', 'Treasure Hunter', 'Find all the chests'), ach('A3', 'Legend', 'Finish the game on hard')]

function mockFetch(): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (u: any) => {
    const url = String(u)
    if (url.includes('GetGlobalAchievementPercentagesForApp')) return json({ achievementpercentages: { achievements: [{ name: 'A1', percent: 50 }] } })
    const lista = url.includes('l=brazilian') ? PT : EN
    return json({ game: { availableGameStats: { achievements: lista } } })
  })
}

function conq(jogo: string, plat: string, api: string, nome: string, desc: string, em: number | null = 1000): void {
  executar('INSERT INTO conquistas (jogo_id, plataforma, api_nome, nome, descricao, desbloqueada_em) VALUES (?,?,?,?,?,?)', [jogo, plat, api, nome, desc, em])
}
function jogo(id: string, loja: string, nome: string, extra: { steam?: number; arte?: number } = {}): void {
  executar(
    'INSERT INTO jogos (id, loja, id_loja, nome, steam_app_id, arte_app_id, possuido, criado_em) VALUES (?,?,?,?,?,?,?,?)',
    [id, loja, id, nome, extra.steam ?? null, extra.arte ?? null, loja === 'steam' ? 1 : 0, 1]
  )
}

beforeAll(async () => {
  await abrirBanco(':memory:')
})
beforeEach(() => {
  executar('DELETE FROM jogos')
  executar('DELETE FROM conquistas')
  executar('DELETE FROM checklist_steam')
  __limparCacheLevar()
  vi.mocked(buscarAppId).mockResolvedValue(null)
  mockFetch()
})
afterEach(() => vi.restoreAllMocks())

describe('prepararPareamento', () => {
  it('casa por nome em inglês e em português, e guarda o appid achado', async () => {
    jogo('gog:1', 'gog', 'Jogo X')
    vi.mocked(buscarAppId).mockResolvedValue(777)
    conq('gog:1', 'gog', 'g1', 'First Blood™', '')
    conq('gog:1', 'gog', 'g2', 'Caçador de tesouros', '')
    const p = await prepararPareamento('gog:1')
    expect(p.steamAppId).toBe(777)
    expect(p.origem).toBe('loja')
    expect(p.totalSteam).toBe(3)
    expect(p.pares.map((x) => [x.origem?.apiNome, x.steam.apiNome, x.motivo]).sort()).toEqual([
      ['g1', 'A1', 'nome'],
      ['g2', 'A2', 'nome']
    ])
    expect(consultar<{ a: number }>("SELECT arte_app_id a FROM jogos WHERE id='gog:1'")[0].a).toBe(777)
    expect(p.temNaSteam).toBe(false)
  })

  it('casa pela descrição quando o nome é outro', async () => {
    jogo('gog:2', 'gog', 'Jogo X', { arte: 5 })
    conq('gog:2', 'gog', 'x', 'Chefão final', 'Finish the game on hard')
    const p = await prepararPareamento('gog:2')
    expect(p.pares).toHaveLength(1)
    expect(p.pares[0]).toMatchObject({ motivo: 'descricao' })
    expect(p.pares[0].steam.apiNome).toBe('A3')
    expect(p.pares[0].confianca).toBeLessThan(1)
    expect(buscarAppId).not.toHaveBeenCalled()
  })

  it('cada conquista Steam casa uma vez só; o resto vai para semPar; jaTem e temNaSteam', async () => {
    jogo('gog:3', 'gog', 'Jogo X', { arte: 5 })
    jogo('steam:5', 'steam', 'Jogo X', { steam: 5 })
    conq('gog:3', 'gog', 'a', 'First Blood', '')
    conq('gog:3', 'gog', 'b', 'First Blood!', '')
    conq('gog:3', 'gog', 'c', 'Nada a ver', 'outra coisa')
    conq('gog:3', 'gog', 'd', 'Bloqueada', '', null)
    conq('steam:5', 'steam', 'A1', 'First Blood', '', 5)
    const p = await prepararPareamento('gog:3')
    expect(p.temNaSteam).toBe(true)
    expect(p.pares).toHaveLength(1)
    expect(p.pares[0].origem?.apiNome).toBe('a') // nome idêntico vence
    expect(p.pares[0].steam.jaTem).toBe(true)
    expect(p.pares[0].steam.pct).toBe(50)
    expect(p.semPar.map((o) => o?.apiNome).sort()).toEqual(['b', 'c'])
  })

  it('sem conquistas de origem usa o checklist manual', async () => {
    jogo('epic:rdr2', 'epic', 'RDR2', { arte: 5 })
    expect(lerChecklist('epic:rdr2')).toEqual([])
    salvarChecklist('epic:rdr2', ['A2', 'A3'])
    expect(lerChecklist('epic:rdr2').sort()).toEqual(['A2', 'A3'])
    const p = await prepararPareamento('epic:rdr2')
    expect(p.origem).toBe('manual')
    expect(p.pares.map((x) => x.steam.apiNome).sort()).toEqual(['A2', 'A3'])
    expect(p.pares.every((x) => x.motivo === 'manual' && x.confianca === 1 && x.origem === null)).toBe(true)
    salvarChecklist('epic:rdr2', ['A1'])
    expect(lerChecklist('epic:rdr2')).toEqual(['A1'])
  })

  it('jogo da Steam devolve vazio sem chamar a API', async () => {
    jogo('steam:9', 'steam', 'Outro', { steam: 9 })
    const p = await prepararPareamento('steam:9')
    expect(p).toMatchObject({ steamAppId: 9, temNaSteam: true, pares: [], semPar: [], totalSteam: 0 })
    expect(fetch).not.toHaveBeenCalled()
  })

  it('sem appid na Steam devolve vazio', async () => {
    jogo('gog:4', 'gog', 'Sem Steam')
    const p = await prepararPareamento('gog:4')
    expect(p.steamAppId).toBeNull()
    expect(p.pares).toEqual([])
  })

  it('usa cache do schema', async () => {
    jogo('gog:5', 'gog', 'J', { arte: 5 })
    await prepararPareamento('gog:5')
    const n = vi.mocked(fetch).mock.calls.length
    await prepararPareamento('gog:5')
    expect(vi.mocked(fetch).mock.calls.length).toBe(n)
  })
})
