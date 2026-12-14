import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { abrirBanco, consultar, executar } from '../../banco'
import {
  __ajustarEsperaXbox,
  codigoDaUrlXbox,
  REDIRECT_XBOX,
  renovarXbox,
  sincronizarBibliotecaXbox,
  sincronizarConquistasXbox,
  trocarCodigoXbox,
  urlLoginXbox,
  type TokensXbox
} from '../xbox'

const tokens: TokensXbox = {
  accessToken: 'ACC123', refreshToken: 'REF456', expiraEm: Date.now() + 3_600_000,
  uhs: 'UHS789', xsts: 'XSTS000', xstsExpiraEm: Date.now() + 3_600_000, xuid: '2533274', gamertag: 'Fulano'
}

const resp = (corpo: unknown, status = 200): Response => new Response(JSON.stringify(corpo), { status })

function mockFetch(rotas: Record<string, (url: string, init?: RequestInit) => Response>): ReturnType<typeof vi.fn> {
  const f = vi.fn(async (url: string, init?: RequestInit) => {
    for (const [pedaco, fn] of Object.entries(rotas)) if (url.includes(pedaco)) return fn(url, init)
    return new Response('{}', { status: 404 })
  })
  vi.stubGlobal('fetch', f)
  return f
}

const rotasAuth = {
  'oauth2/v2.0/token': () => resp({ access_token: 'MSA_A', refresh_token: 'MSA_R', expires_in: 3600 }),
  'user/authenticate': () => resp({ Token: 'USERTOK' }),
  'xsts/authorize': () =>
    resp({ Token: 'XSTSTOK', NotAfter: '2030-01-01T00:00:00.0000000Z', DisplayClaims: { xui: [{ uhs: 'UHS1', xid: '999', gtg: 'Gamer' }] } })
}

beforeAll(async () => {
  await abrirBanco(':memory:')
  __ajustarEsperaXbox(1)
})
beforeEach(() => {
  executar('DELETE FROM conquistas')
  executar('DELETE FROM jogos')
  executar('DELETE FROM ajustes')
})
afterEach(() => vi.unstubAllGlobals())

describe('login', () => {
  it('URL de login e código', () => {
    const u = urlLoginXbox('meu-id')
    expect(u).toContain('client_id=meu-id')
    expect(u).toContain(encodeURIComponent(REDIRECT_XBOX))
    expect(u).toContain('XboxLive.signin')
    expect(codigoDaUrlXbox(`${REDIRECT_XBOX}?code=abc123&lc=1046`)).toBe('abc123')
    expect(codigoDaUrlXbox(`${REDIRECT_XBOX}?error=access_denied`)).toBeNull()
    expect(codigoDaUrlXbox('https://outro.com/?code=x')).toBeNull()
    expect(codigoDaUrlXbox('lixo')).toBeNull()
  })

  it('cadeia MSA -> usuário -> XSTS', async () => {
    const f = mockFetch(rotasAuth)
    const t = await trocarCodigoXbox('cid', 'COD')
    expect(t).toMatchObject({ accessToken: 'MSA_A', refreshToken: 'MSA_R', uhs: 'UHS1', xsts: 'XSTSTOK', xuid: '999', gamertag: 'Gamer' })
    expect(t.xstsExpiraEm).toBe(Date.parse('2030-01-01T00:00:00Z'))
    const corpoUser = JSON.parse(String(f.mock.calls[1][1].body))
    expect(corpoUser.Properties.RpsTicket).toBe('d=MSA_A')
    expect(f.mock.calls[0][1].body).toContain('grant_type=authorization_code')
    const r = await renovarXbox('cid', t)
    expect(r.gamertag).toBe('Gamer')
    expect(String(f.mock.calls[3][1].body)).toContain('grant_type=refresh_token')
  })

  it('XErr vira mensagem em português', async () => {
    mockFetch({ ...rotasAuth, 'xsts/authorize': () => resp({ XErr: 2148916233 }, 401) })
    await expect(trocarCodigoXbox('cid', 'COD')).rejects.toThrow(/não tem perfil Xbox/)
    mockFetch({ ...rotasAuth, 'xsts/authorize': () => resp({ XErr: 2148916238 }, 401) })
    await expect(trocarCodigoXbox('cid', 'COD')).rejects.toThrow(/menor de idade/)
  })

  it('erro não vaza tokens', async () => {
    mockFetch({ ...rotasAuth, 'user/authenticate': () => resp({}, 400) })
    const e = (await trocarCodigoXbox('cid', 'COD').catch((x) => x as Error)) as Error
    expect(e.message).not.toContain('MSA_A')
  })
})

const titulosApi = {
  titles: [
    {
      titleId: '111', name: 'Jogo A', type: 'Game', pfn: 'Studio.JogoA_abc123', serviceConfigId: 'scid-a',
      images: [
        { type: 'Poster', url: 'http://img/poster.jpg' },
        { type: 'SuperHeroArt', url: 'http://img/hero.jpg' }
      ],
      achievement: { currentAchievements: 2, totalAchievements: 3, currentGamerscore: 30, totalGamerscore: 100 },
      titleHistory: { lastTimePlayed: '2025-05-05T10:00:00.1234567Z' }
    },
    { titleId: '222', name: 'Jogo B', type: 'Game', achievement: { currentAchievements: 0, totalAchievements: 0, currentGamerscore: 0 } },
    { titleId: '333', name: 'App', type: 'App' }
  ]
}

describe('biblioteca', () => {
  it('grava jogos, reaproveita xbox:<pfn> e guarda minutos', async () => {
    executar(
      `INSERT INTO jogos (id, loja, id_loja, nome, instalado, possuido, status, nota, criado_em) VALUES ('xbox:Studio.JogoA_abc123','xbox','Studio.JogoA_abc123','Meu Jogo A',1,0,'jogando',9,1)`
    )
    mockFetch({
      titlehub: () => resp(titulosApi),
      'userstats.xboxlive.com': () => resp({ users: [{ xuid: 'X', scids: [{ scid: 'scid-a', stats: [{ statname: 'MinutesPlayed', type: 'Integer', value: '125' }] }] }] })
    })
    const r = await sincronizarBibliotecaXbox(tokens)
    expect(r).toEqual({ possuidos: 2, novos: 1, gamerscore: 30 })
    const a = consultar<any>("SELECT * FROM jogos WHERE id = 'xbox:Studio.JogoA_abc123'")[0]
    expect(a.nome).toBe('Meu Jogo A')
    expect(a.status).toBe('jogando')
    expect(a.nota).toBe(9)
    expect(a.instalado).toBe(1)
    expect(a.possuido).toBe(1)
    expect(a.capa_url).toBe('https://img/poster.jpg')
    expect(a.heroi_url).toBe('https://img/hero.jpg')
    expect(a.minutos_loja).toBe(125)
    expect(JSON.parse(a.instalar).uri).toBe('ms-windows-store://pdp/?PFN=Studio.JogoA_abc123')
    expect(a.ultima_vez).toBe(Date.parse('2025-05-05T10:00:00.123Z'))
    const b = consultar<any>("SELECT * FROM jogos WHERE id = 'xbox:title-222'")[0]
    expect(b.nome).toBe('Jogo B')
    expect(b.instalar).toBeNull()
    expect(b.instalado).toBe(0)
    expect(consultar("SELECT id FROM jogos WHERE id LIKE '%333'")).toHaveLength(0)
  })
})

describe('conquistas', () => {
  const conqApi = {
    achievements: [
      {
        id: '1', name: 'Primeira', description: 'Fez a primeira', lockedDescription: 'Faça a primeira', progressState: 'Achieved',
        progression: { timeUnlocked: '2024-03-04T05:06:07.1234567Z' }, mediaAssets: [{ name: 'i', type: 'Icon', url: 'http://i/1.png' }],
        isSecret: false, rarity: { currentPercentage: 42.5 }
      },
      {
        id: '2', name: 'Segunda', description: 'real', lockedDescription: 'bloqueada', progressState: 'NotStarted',
        progression: { timeUnlocked: '0001-01-01T00:00:00.0000000Z' }, mediaAssets: [], isSecret: true, rarity: { currentPercentage: 3 }
      }
    ]
  }

  it('grava com raridade e data, e não refaz o que está em dia', async () => {
    mockFetch({ titlehub: () => resp(titulosApi), userstats: () => resp({}, 403) })
    await sincronizarBibliotecaXbox(tokens)
    const f = mockFetch({ 'achievements.xboxlive.com': () => resp(conqApi) })
    const r = await sincronizarConquistasXbox(tokens)
    expect(r).toEqual({ jogos: 1, erros: [] })
    expect(f.mock.calls[0][0]).toContain('titleId=111')
    const linhas = consultar<any>("SELECT * FROM conquistas WHERE jogo_id = 'xbox:title-111' ORDER BY api_nome")
    expect(linhas).toHaveLength(2)
    expect(linhas[0]).toMatchObject({ plataforma: 'xbox', nome: 'Primeira', pct: 42.5, oculta: 0, icone: 'https://i/1.png' })
    expect(linhas[0].desbloqueada_em).toBe(Date.parse('2024-03-04T05:06:07.123Z'))
    expect(linhas[1]).toMatchObject({ oculta: 1, desbloqueada_em: null, descricao: 'bloqueada' })
    const j = consultar<any>("SELECT * FROM jogos WHERE id = 'xbox:title-111'")[0]
    expect(j).toMatchObject({ tem_conquistas: 1, conq_total: 2, conq_feitas: 1 })
  })

  it('paginação e erro por jogo', async () => {
    mockFetch({ titlehub: () => resp(titulosApi), userstats: () => resp({}, 403) })
    await sincronizarBibliotecaXbox(tokens)
    let n = 0
    mockFetch({
      'achievements.xboxlive.com': (u) => {
        n++
        return u.includes('continuationToken')
          ? resp({ achievements: [conqApi.achievements[1]] })
          : resp({ achievements: [conqApi.achievements[0]], pagingInfo: { continuationToken: 'T2' } })
      }
    })
    await sincronizarConquistasXbox(tokens)
    expect(n).toBe(2)
    expect(consultar("SELECT 1 FROM conquistas WHERE jogo_id = 'xbox:title-111'")).toHaveLength(2)
    mockFetch({ 'achievements.xboxlive.com': () => resp({}, 403) })
    const r = await sincronizarConquistasXbox(tokens, { forcar: true })
    expect(r.jogos).toBe(0)
    expect(r.erros[0]).toContain('Jogo A')
  })
})

describe('filtro da biblioteca do Xbox', async () => {
  const { tituloEntra } = await import('../xbox')
  const base = { titleId: '1', nome: 'Jogo', aparelhos: ['PC'], tipoMidia: 'Application', gamePass: false, aVenda: true, atual: 0, total: 0, gs: 0, temConquistas: false }
  it('entra só jogo de PC instalável e fora do Game Pass (a não ser que ele peça)', () => {
    expect(tituloEntra(base, false)).toBe(true)
    expect(tituloEntra({ ...base, aparelhos: ['XboxOne', 'XboxSeries'] }, false)).toBe(false)
    expect(tituloEntra({ ...base, aparelhos: ['Xbox360', 'PC', 'XboxOne'], tipoMidia: 'XboxOriginalGame' }, true)).toBe(true)
    expect(tituloEntra({ ...base, aparelhos: ['Xbox360', 'XboxOne'], tipoMidia: 'XboxOriginalGame' }, true)).toBe(false)
    expect(tituloEntra({ ...base, aparelhos: [], tipoMidia: 'Xbox360Game' }, true)).toBe(false)
    expect(tituloEntra({ ...base, nome: 'RUSH: A Disney • PIXAR Adventure Demo' }, true)).toBe(false)
    expect(tituloEntra({ ...base, aVenda: false }, true)).toBe(false)
    expect(tituloEntra({ ...base, gamePass: true }, false)).toBe(false)
    expect(tituloEntra({ ...base, gamePass: true }, true)).toBe(true)
    expect(tituloEntra({ ...base, gamePass: true }, false, new Set(['1']))).toBe(true)
    expect(tituloEntra({ ...base, gamePass: true }, false, new Set(['2']))).toBe(false)
    expect(tituloEntra({ ...base, gamePass: true, aVenda: false }, false, new Set(['1']))).toBe(false)
  })
})

describe('instalar pelo app Xbox', async () => {
  const { uriInstalarXbox } = await import('../xbox')
  it('usa msxbox com productId e cai na Store sem ele', () => {
    expect(uriInstalarXbox('A.B_123', '9NBLGGH4R315')).toBe('msxbox://game/?productId=9NBLGGH4R315')
    expect(uriInstalarXbox('A.B_123')).toBe('ms-windows-store://pdp/?PFN=A.B_123')
    expect(uriInstalarXbox(undefined, undefined)).toBeNull()
  })
})
