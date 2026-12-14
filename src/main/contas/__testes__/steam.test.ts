import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { abrirBanco, consultar, executar } from '../../banco'
import {
  __ajustarEsperaSteam,
  sincronizarBibliotecaSteam,
  sincronizarConquistasSteam,
  validarCredSteam,
  type CredSteam
} from '../steam'

const CHAVE_REAL = process.env.ZENITH_STEAM_KEY
const STEAM_ID_REAL = process.env.ZENITH_STEAM_ID ?? ''
const temChave = !!CHAVE_REAL && !!STEAM_ID_REAL

const CHAVE_FALSA = 'CHAVEFALSA0123456789ABCDEF012345'
const credFalsa: CredSteam = { chave: CHAVE_FALSA, steamId: '76561190000000000' }

function resposta(corpo: unknown, status = 200): Response {
  return new Response(JSON.stringify(corpo), { status, headers: { 'Content-Type': 'application/json' } })
}

beforeAll(async () => {
  await abrirBanco(':memory:')
  __ajustarEsperaSteam(1) // testes sem esperar o backoff real
})

beforeEach(() => {
  executar('DELETE FROM conquistas')
  executar('DELETE FROM jogos')
})

afterEach(() => {
  vi.restoreAllMocks()
})

describe('integração com a Steam real', () => {
  const cred: CredSteam = { chave: CHAVE_REAL ?? '', steamId: STEAM_ID_REAL }

  it.skipIf(!temChave)('valida a chave e devolve o nome do perfil', async () => {
    const r = await validarCredSteam(cred)
    expect(r.ok).toBe(true)
    expect(r.nomePerfil).toBeTruthy()
  })

  it.skipIf(!temChave)('sincroniza a biblioteca e as conquistas do Persona 3 Reload', async () => {
    const lib = await sincronizarBibliotecaSteam(cred)
    expect(lib.possuidos).toBeGreaterThan(100)
    const p3 = consultar<any>('SELECT * FROM jogos WHERE id = ?', ['steam:2161700'])[0]
    expect(p3).toBeTruthy()
    expect(p3.possuido).toBe(1)

    const r = await sincronizarConquistasSteam(cred, { jogoIds: ['steam:2161700'], forcar: true })
    expect(r.erros).toEqual([])
    const j = consultar<any>('SELECT conq_total, conq_feitas FROM jogos WHERE id = ?', ['steam:2161700'])[0]
    expect(j.conq_total).toBe(56)
    expect(j.conq_feitas).toBeGreaterThanOrEqual(12)
    const linhas = consultar<any>("SELECT nome, pct FROM conquistas WHERE jogo_id = 'steam:2161700' AND plataforma = 'steam'")
    expect(linhas.length).toBe(56)
    expect(linhas.every((l) => l.nome && typeof l.pct === 'number')).toBe(true)
  }, 60_000)
})

describe('biblioteca (fetch simulado)', () => {
  it('não mexe em instalado, pasta, status, nota e oculto de jogo já detectado; insere os novos', async () => {
    executar(
      `INSERT INTO jogos (id, loja, id_loja, nome, instalado, pasta, status, nota, oculto, ultima_vez, criado_em)
       VALUES ('steam:291550', 'steam', '291550', 'Brawlhalla', 1, 'C:\\Jogos\\Brawlhalla', 'zerado', 9, 1, 500000, 1)`
    )
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      resposta({
        response: {
          game_count: 2,
          games: [
            { appid: 291550, name: 'Brawlhalla', playtime_forever: 300, rtime_last_played: 100, has_community_visible_stats: true },
            { appid: 2161700, name: 'Persona 3 Reload', playtime_forever: 60, playtime_2weeks: 30, rtime_last_played: 2000, has_community_visible_stats: true }
          ]
        }
      })
    )
    const r = await sincronizarBibliotecaSteam(credFalsa)
    expect(r).toEqual({ possuidos: 2, novos: 1 })

    const b = consultar<any>('SELECT * FROM jogos WHERE id = ?', ['steam:291550'])[0]
    expect(b.instalado).toBe(1)
    expect(b.pasta).toBe('C:\\Jogos\\Brawlhalla')
    expect(b.status).toBe('zerado')
    expect(b.nota).toBe(9)
    expect(b.oculto).toBe(1)
    expect(b.possuido).toBe(1)
    expect(b.minutos_loja).toBe(300)
    expect(b.ultima_vez).toBe(500000) // MAX(atual, nova)
    expect(JSON.parse(b.instalar)).toEqual({ tipo: 'uri', uri: 'steam://install/291550' })

    const n = consultar<any>('SELECT * FROM jogos WHERE id = ?', ['steam:2161700'])[0]
    expect(n.instalado).toBe(0)
    expect(n.possuido).toBe(1)
    expect(n.status).toBe('jogando')
    expect(n.ultima_vez).toBe(2_000_000)
    expect(n.tem_conquistas).toBe(1)
    expect(JSON.parse(n.lancar)).toEqual({ tipo: 'uri', uri: 'steam://rungameid/2161700' })

    // segunda rodada: nada novo
    expect((await sincronizarBibliotecaSteam(credFalsa)).novos).toBe(0)
  })
})

describe('conquistas (fetch simulado)', () => {
  it('grava conquistas, pct (string), "Conquista secreta" e contagens', async () => {
    executar(
      `INSERT INTO jogos (id, loja, id_loja, nome, instalado, possuido, tem_conquistas, criado_em)
       VALUES ('steam:1', 'steam', '1', 'Jogo Um', 0, 1, 1, 1)`
    )
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (entrada) => {
      const url = String(entrada)
      if (url.includes('GetSchemaForGame'))
        return resposta({
          game: {
            availableGameStats: {
              achievements: [
                { name: 'A', displayName: 'Primeira', description: 'Faça algo', icon: 'i1', icongray: 'g1', hidden: 0 },
                { name: 'B', displayName: 'Segredo', description: '', icon: 'i2', icongray: 'g2', hidden: 1 }
              ]
            }
          }
        })
      if (url.includes('GetPlayerAchievements'))
        return resposta({
          playerstats: {
            success: true,
            achievements: [
              { apiname: 'A', achieved: 1, unlocktime: 1700000000 },
              { apiname: 'B', achieved: 0, unlocktime: 0 }
            ]
          }
        })
      return resposta({ achievementpercentages: { achievements: [{ name: 'A', percent: '42.5' }, { name: 'B', percent: 3 }] } })
    })
    const progresso: [number, number][] = []
    const r = await sincronizarConquistasSteam(credFalsa, { aoProgresso: (f, t) => progresso.push([f, t]) })
    expect(r).toEqual({ jogos: 1, conquistas: 2, erros: [] })
    expect(progresso).toEqual([[1, 1]])

    const j = consultar<any>('SELECT conq_total, conq_feitas, conquistas_sinc_em FROM jogos WHERE id = ?', ['steam:1'])[0]
    expect(j.conq_total).toBe(2)
    expect(j.conq_feitas).toBe(1)
    expect(j.conquistas_sinc_em).toBeGreaterThan(0)
    const a = consultar<any>("SELECT * FROM conquistas WHERE api_nome = 'A'")[0]
    expect(a.desbloqueada_em).toBe(1_700_000_000_000)
    expect(a.pct).toBe(42.5)
    const b = consultar<any>("SELECT * FROM conquistas WHERE api_nome = 'B'")[0]
    expect(b.descricao).toBe('Conquista secreta')
    expect(b.oculta).toBe(1)
    expect(b.desbloqueada_em).toBeNull()

    // sem forcar, já sincronizado e sem jogo novo desde então: pula
    const r2 = await sincronizarConquistasSteam(credFalsa)
    expect(r2.jogos).toBe(0)
  })

  it('"Requested app has no stats" marca tem_conquistas = 0', async () => {
    executar(
      `INSERT INTO jogos (id, loja, id_loja, nome, instalado, possuido, tem_conquistas, criado_em)
       VALUES ('steam:2', 'steam', '2', 'Sem Stats', 0, 1, 1, 1)`
    )
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (entrada) => {
      const url = String(entrada)
      if (url.includes('GetSchemaForGame'))
        return resposta({ game: { availableGameStats: { achievements: [{ name: 'X', displayName: 'X' }] } } })
      return resposta({ playerstats: { error: 'Requested app has no stats', success: false } }, 400)
    })
    const r = await sincronizarConquistasSteam(credFalsa)
    expect(r.erros).toEqual([])
    expect(consultar<any>('SELECT tem_conquistas FROM jogos WHERE id = ?', ['steam:2'])[0].tem_conquistas).toBe(0)
  })
})

describe('validação e segurança da chave', () => {
  it('403 vira "Chave inválida"', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('Forbidden', { status: 403 }))
    expect(await validarCredSteam(credFalsa)).toEqual({ ok: false, erro: 'Chave inválida' })
  })

  it('sem jogador = "SteamID não encontrado"', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => resposta({ response: { players: [] } }))
    expect(await validarCredSteam(credFalsa)).toEqual({ ok: false, erro: 'SteamID não encontrado' })
  })

  it('mensagens de erro nunca contêm a chave (rede falhando com a URL completa na mensagem)', async () => {
    const espiao = vi.spyOn(globalThis, 'fetch').mockImplementation(async (entrada) => {
      throw new Error(`request to ${String(entrada)} failed, key=${CHAVE_FALSA}`)
    })
    executar(
      `INSERT INTO jogos (id, loja, id_loja, nome, instalado, possuido, tem_conquistas, criado_em)
       VALUES ('steam:3', 'steam', '3', 'Jogo Três', 0, 1, 1, 1)`
    )

    const v = await validarCredSteam(credFalsa)
    expect(v.ok).toBe(false)
    expect(v.erro).toBeTruthy()
    expect(v.erro).not.toContain(CHAVE_FALSA)
    expect(v.erro).not.toMatch(/key=(?!\*\*\*)/)

    const erroBib = await sincronizarBibliotecaSteam(credFalsa).then(
      () => '',
      (e: Error) => e.message
    )
    expect(erroBib).toBeTruthy()
    expect(erroBib).not.toContain(CHAVE_FALSA)
    expect(erroBib).not.toMatch(/key=(?!\*\*\*)/)

    const c = await sincronizarConquistasSteam(credFalsa, { forcar: true })
    expect(c.erros.length).toBe(1)
    expect(c.erros.join('\n')).not.toContain(CHAVE_FALSA)
    expect(c.erros.join('\n')).not.toMatch(/key=(?!\*\*\*)/)
    expect(espiao).toHaveBeenCalled() // houve retentativas
    expect(espiao.mock.calls.length).toBeGreaterThanOrEqual(3)
  })

  it('erro 5xx persistente também não vaza a chave', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('x', { status: 503 }))
    const v = await validarCredSteam(credFalsa)
    expect(v.ok).toBe(false)
    expect(v.erro).not.toContain(CHAVE_FALSA)
  })
})
