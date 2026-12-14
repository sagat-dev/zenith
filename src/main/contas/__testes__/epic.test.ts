import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { abrirBanco, consultar, executar } from '../../banco'
import {
  __ajustarEsperaEpic,
  URL_LOGIN_EPIC,
  codigoDaPaginaEpic,
  renovarEpic,
  sincronizarBibliotecaEpic,
  sincronizarConquistasEpic,
  trocarCodigoEpic,
  type TokensEpic
} from '../epic'

const tokens: TokensEpic = { accessToken: 'ACESSO-SECRETO', refreshToken: 'REFRESH-SECRETO', expiraEm: Date.now() + 7e6, accountId: 'acc1' }

const json = (c: unknown, status = 200): Response =>
  new Response(JSON.stringify(c), { status, headers: { 'Content-Type': 'application/json' } })

beforeAll(async () => {
  await abrirBanco(':memory:')
  __ajustarEsperaEpic(1)
})
beforeEach(() => executar('DELETE FROM jogos'))
afterEach(() => vi.restoreAllMocks())

describe('login', () => {
  it('extrai o código da página', () => {
    expect(codigoDaPaginaEpic('{"redirectUrl":"x","authorizationCode":"abc123","sid":null}')).toBe('abc123')
    expect(codigoDaPaginaEpic('<pre>{"authorizationCode":"zzz"}</pre>')).toBe('zzz')
    expect(codigoDaPaginaEpic('{"authorizationCode":null}')).toBeNull()
    expect(codigoDaPaginaEpic('')).toBeNull()
    expect(URL_LOGIN_EPIC).toContain('34a02cf8f4414e29b15921876da36f9a')
  })

  it('troca o código por tokens e renova', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () =>
      json({ access_token: 'A', refresh_token: 'R', expires_in: 7200, account_id: 'id9', displayName: 'Fulano' })
    )
    const t = await trocarCodigoEpic('cod')
    expect(t).toMatchObject({ accessToken: 'A', refreshToken: 'R', accountId: 'id9', displayName: 'Fulano' })
    expect(t.expiraEm).toBeGreaterThan(Date.now())
    const init = f.mock.calls[0][1] as RequestInit
    expect(String(init.body)).toContain('grant_type=authorization_code')
    await renovarEpic(t)
    expect(String((f.mock.calls[1][1] as RequestInit).body)).toContain('grant_type=refresh_token')
  })

  it('erro não vaza token', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => json({ errorMessage: 'ruim REFRESH-SECRETO' }, 400))
    const e = (await renovarEpic(tokens).catch((x) => x)) as Error
    expect(e.message).not.toContain('REFRESH-SECRETO')
  })
})

function simularLoja(): void {
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input: any) => {
    const url = new URL(String(input))
    if (url.pathname.endsWith('/library/api/public/items')) {
      if (!url.searchParams.get('cursor')) {
        return json({
          records: [
            { namespace: 'n1', catalogItemId: 'c1', appName: 'Sugar' },
            { namespace: 'n1', catalogItemId: 'c2', appName: 'DlcApp' }
          ],
          responseMetadata: { nextCursor: 'p2' }
        })
      }
      return json({ records: [{ namespace: 'n2', catalogItemId: 'c3', appName: 'Rdr' }], responseMetadata: {} })
    }
    if (url.pathname.includes('/namespace/n1/')) {
      return json({
        c1: { title: 'Jogo Um™', categories: [{ path: 'games' }, { path: 'applications' }] },
        c2: { title: 'Jogo Um DLC', categories: [{ path: 'addons' }], mainGameItem: { id: 'c1' } }
      })
    }
    return json({ c3: { title: 'Red Dead Redemption 2', categories: [{ path: 'games' }] } })
  })
}

describe('biblioteca', () => {
  it('pagina, filtra DLC e grava', async () => {
    simularLoja()
    const r = await sincronizarBibliotecaEpic(tokens)
    expect(r).toEqual({ possuidos: 2, novos: 2 })
    const j = consultar<any>("SELECT * FROM jogos WHERE id = 'epic:Sugar'")[0]
    expect(j.possuido).toBe(1)
    expect(j.instalado).toBe(0)
    expect(JSON.parse(j.instalar).uri).toBe('com.epicgames.launcher://apps/n1%3Ac1%3ASugar?action=install')
    expect(consultar("SELECT id FROM jogos WHERE id = 'epic:DlcApp'")).toHaveLength(0)
  })

  it('não duplica o RDR2 já instalado e preserva status', async () => {
    executar(
      `INSERT INTO jogos (id, loja, id_loja, nome, instalado, pasta, lancar, status, nota, criado_em)
       VALUES ('epic:pasta-reddeadredemption2', 'epic', 'pasta-reddeadredemption2', 'Red Dead Redemption 2', 1, 'C:\\G', '{"tipo":"exe","caminho":"x"}', 'jogando', 9, 1)`
    )
    simularLoja()
    const r = await sincronizarBibliotecaEpic(tokens)
    expect(r.novos).toBe(1)
    const rdr = consultar<any>("SELECT * FROM jogos WHERE nome LIKE 'Red Dead%'")
    expect(rdr).toHaveLength(1)
    expect(rdr[0]).toMatchObject({ id: 'epic:pasta-reddeadredemption2', possuido: 1, instalado: 1, status: 'jogando', nota: 9 })
    expect(JSON.parse(rdr[0].instalar).uri).toContain('action=install')
    expect(rdr[0].lancar).toContain('"exe"')
  })

  it('idempotente', async () => {
    simularLoja()
    await sincronizarBibliotecaEpic(tokens)
    simularLoja()
    expect((await sincronizarBibliotecaEpic(tokens)).novos).toBe(0)
  })
})

describe('conquistas', () => {
  it('não suportado', async () => {
    expect(await sincronizarConquistasEpic(tokens)).toEqual({ suportado: false, jogos: 0, erros: [] })
  })
})
