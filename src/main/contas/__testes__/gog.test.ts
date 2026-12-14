import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { deflateSync } from 'zlib'
import { abrirBanco, consultar, executar } from '../../banco'
import {
  __ajustarEsperaGog,
  codigoDaUrlGog,
  renovarGog,
  sincronizarBibliotecaGog,
  sincronizarConquistasGog,
  trocarCodigoGog,
  URL_LOGIN_GOG,
  type TokensGog
} from '../gog'

const tokens: TokensGog = { accessToken: 'ACC123', refreshToken: 'REF456', expiraEm: Date.now() + 3_600_000, userId: '777' }

const ok = (corpo: unknown): Response => new Response(typeof corpo === 'string' ? corpo : JSON.stringify(corpo), { status: 200 })

function mockFetch(rotas: Record<string, (url: string) => Response>): ReturnType<typeof vi.fn> {
  const f = vi.fn(async (url: string) => {
    for (const [pedaco, fn] of Object.entries(rotas)) if (url.includes(pedaco)) return fn(url)
    return new Response('{}', { status: 404 })
  })
  vi.stubGlobal('fetch', f)
  return f
}

beforeAll(async () => {
  await abrirBanco(':memory:')
  __ajustarEsperaGog(1)
})
beforeEach(() => {
  executar('DELETE FROM conquistas')
  executar('DELETE FROM jogos')
  executar('DELETE FROM ajustes')
})
afterEach(() => vi.unstubAllGlobals())

describe('login', () => {
  it('URL de login tem client_id e redirect', () => {
    expect(URL_LOGIN_GOG).toContain('client_id=46899977096215655')
    expect(URL_LOGIN_GOG).toContain(encodeURIComponent('https://embed.gog.com/on_login_success?origin=client'))
  })
  it('codigoDaUrlGog', () => {
    expect(codigoDaUrlGog('https://embed.gog.com/on_login_success?origin=client&code=abc123')).toBe('abc123')
    expect(codigoDaUrlGog('https://embed.gog.com/on_login_success?origin=client')).toBeNull()
    expect(codigoDaUrlGog('https://auth.gog.com/auth?code=x')).toBeNull()
    expect(codigoDaUrlGog('lixo')).toBeNull()
  })
  it('troca o código por tokens e pega o perfil', async () => {
    const f = mockFetch({
      'auth.gog.com/token': () => ok({ access_token: 'A', refresh_token: 'R', expires_in: 3600, user_id: '42' }),
      'userData.json': () => ok({ username: 'fulano', avatar: '//images.gog.com/x_avm.jpg' })
    })
    const t = await trocarCodigoGog('CODIGO')
    expect(t).toMatchObject({ accessToken: 'A', refreshToken: 'R', userId: '42', nome: 'fulano', avatar: 'https://images.gog.com/x_avm.jpg' })
    expect(t.expiraEm).toBeGreaterThan(Date.now())
    expect(String(f.mock.calls[0][0])).toContain('grant_type=authorization_code')
  })
  it('erro não vaza código nem segredo', async () => {
    mockFetch({ 'auth.gog.com/token': () => new Response('{}', { status: 400 }) })
    const e = await trocarCodigoGog('SEGREDO_CODE').catch((x) => x as Error) as Error
    expect(e.message).not.toContain('SEGREDO_CODE')
    expect(e.message).not.toContain('9d85c43b')
  })
  it('renova com refresh_token e mantém o perfil', async () => {
    const f = mockFetch({ 'auth.gog.com/token': () => ok({ access_token: 'A2', refresh_token: 'R2', expires_in: 100, user_id: '777' }) })
    const n = await renovarGog({ ...tokens, nome: 'x' })
    expect(n).toMatchObject({ accessToken: 'A2', refreshToken: 'R2', nome: 'x' })
    expect(String(f.mock.calls[0][0])).toContain('grant_type=refresh_token')
  })
})

describe('biblioteca', () => {
  it('grava só jogos, em várias páginas', async () => {
    mockFetch({
      'page=1': () => ok({ totalPages: 2, products: [{ id: 1, title: 'Jogo A', isGame: true }, { id: 9, title: 'Filme', isGame: false }] }),
      'page=2': () => ok({ totalPages: 2, products: [{ id: 2, title: 'Jogo B' }] })
    })
    const r = await sincronizarBibliotecaGog(tokens)
    expect(r).toEqual({ possuidos: 2, novos: 2 })
    const l = consultar<any>('SELECT * FROM jogos ORDER BY id')
    expect(l.map((x) => x.id)).toEqual(['gog:1', 'gog:2'])
    expect(l[0]).toMatchObject({ loja: 'gog', possuido: 1, instalado: 0, status: 'backlog' })
    expect(JSON.parse(l[0].instalar).tipo).toBe('uri')
  })
  it('não duplica nem estraga jogo já detectado localmente', async () => {
    executar(
      `INSERT INTO jogos (id, loja, id_loja, nome, instalado, pasta, status, nota, oculto, criado_em) VALUES ('gog:1','gog','1','Jogo A local',1,'C:\\G',  'jogando', 8, 1, 1)`
    )
    mockFetch({ 'page=1': () => ok({ totalPages: 1, products: [{ id: 1, title: 'Jogo A' }] }) })
    const r = await sincronizarBibliotecaGog(tokens)
    expect(r.novos).toBe(0)
    const l = consultar<any>('SELECT * FROM jogos')
    expect(l).toHaveLength(1)
    expect(l[0]).toMatchObject({ nome: 'Jogo A local', instalado: 1, pasta: 'C:\\G', status: 'jogando', nota: 8, oculto: 1, possuido: 1 })
  })
  it('401 dá mensagem clara', async () => {
    mockFetch({ 'getFilteredProducts': () => new Response('{}', { status: 401 }) })
    await expect(sincronizarBibliotecaGog(tokens)).rejects.toThrow(/entre de novo/)
  })
})

describe('conquistas', () => {
  it('grava conquistas usando o clientId do manifesto', async () => {
    executar(`INSERT INTO jogos (id, loja, id_loja, nome, possuido, criado_em) VALUES ('gog:1','gog','1','A',1,1)`)
    const f = mockFetch({
      'builds?generation=2': () => ok({ items: [{ link: 'https://cdn.gog.com/meta/abc' }] }),
      'cdn.gog.com/meta': () => new Response(deflateSync(Buffer.from(JSON.stringify({ clientId: '555' })))),
      'clients/555/users/777/achievements': () =>
        ok({
          items: [
            { achievement_key: 'K1', name: 'Um', description: 'd', visible: true, image_url_unlocked: 'u', image_url_locked: 'l', date_unlocked: '2024-01-02T03:04:05+0000' },
            { achievement_key: 'K2', name: 'Dois', description: '', visible: false, date_unlocked: null }
          ]
        })
    })
    const r = await sincronizarConquistasGog(tokens)
    expect(r).toMatchObject({ suportado: true, jogos: 1, erros: [] })
    const j = consultar<any>('SELECT * FROM jogos')[0]
    expect(j).toMatchObject({ tem_conquistas: 1, conq_total: 2, conq_feitas: 1 })
    const c = consultar<any>("SELECT * FROM conquistas WHERE plataforma='gog' ORDER BY api_nome")
    expect(c[0].desbloqueada_em).toBe(Date.parse('2024-01-02T03:04:05+0000'))
    expect(c[1]).toMatchObject({ oculta: 1, desbloqueada_em: null })
    expect(f).toHaveBeenCalled()
  })
  it('404 = jogo sem conquistas', async () => {
    executar(`INSERT INTO jogos (id, loja, id_loja, nome, possuido, criado_em) VALUES ('gog:1','gog','1','A',1,1)`)
    mockFetch({})
    const r = await sincronizarConquistasGog(tokens)
    expect(r.erros).toEqual([])
    expect(consultar<any>('SELECT tem_conquistas FROM jogos')[0].tem_conquistas).toBe(0)
  })
})
