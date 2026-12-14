import { beforeAll, afterEach, describe, expect, it, vi } from 'vitest'
import { abrirBanco, ajuste } from '../banco'
import { consultarProdutoPc, jogavelNoPc, produtoParaPc, produtosDaBusca } from '../contas/xboxPc'
import { tituloEntra } from '../contas/xbox'

// Respostas reais (reduzidas) do displaycatalog em 2026-12-13.
const pacote = (plat: string, pfn?: string) => ({ PackageFormat: plat === 'Windows.Desktop' ? 'MSIXVC' : 'XVC', PlatformDependencies: [{ PlatformName: plat }], PackageFamilyName: pfn })
const produto = (id: string, pcs: boolean) => ({
  ProductId: id,
  DisplaySkuAvailabilities: [{ Sku: { SkuType: 'full', Properties: { Packages: [pacote('Windows.Xbox'), ...(pcs ? [pacote('Windows.Desktop', 'Xbox360BackwardCompatibil.PrimaryMXUnleashedMXUnle_ksqcvrsvwz2jp')] : [])] } } }]
})
const buscaMx = { Payload: { Cards: [{ ProductId: 'C3BGK0R0KP38', Title: 'MX Unleashed' }, { ProductId: '9NKX70BBCDRN', Title: 'Forza Horizon 5 Edição Padrão' }, { Title: 'Voe com sua moto' }] } }

const resp = (c: unknown, status = 200) => new Response(JSON.stringify(c), { status })
function mock(rotas: Record<string, () => Response>) {
  const f = vi.fn(async (url: string) => {
    for (const [p, fn] of Object.entries(rotas)) if (url.includes(p)) return fn()
    return resp({}, 404)
  })
  vi.stubGlobal('fetch', f)
  return f
}

beforeAll(async () => {
  await abrirBanco(':memory:')
})
afterEach(() => vi.unstubAllGlobals())

describe('displaycatalog: jogável no PC', () => {
  it('lê as plataformas dos pacotes', () => {
    expect(produtoParaPc(produto('A', true))).toBe(true)
    expect(produtoParaPc(produto('A', false))).toBe(false)
    expect(produtoParaPc({})).toBe(false)
  })
  it('acha os produtos da busca e ignora itens sem ProductId', () => {
    expect(produtosDaBusca(buscaMx).map((p) => p.id)).toEqual(['C3BGK0R0KP38', '9NKX70BBCDRN'])
  })
  it('lookup por titleId decimal', async () => {
    const f = mock({ 'alternateId=XboxTitleId&value=654479291': () => resp({ Products: [produto('BVFB8CBS75R6', true)] }) })
    expect(await consultarProdutoPc('654479291', 'Conker: Live and Reloaded')).toEqual({ pc: true, productId: 'BVFB8CBS75R6' })
    expect(f).toHaveBeenCalledTimes(1)
  })
  it('cai na busca por nome quando o titleId do titlehub não existe no catálogo (MX Unleashed)', async () => {
    mock({
      'alternateId=XboxTitleId': () => resp({ Products: [] }),
      searchResults: () => resp(buscaMx),
      'bigIds=C3BGK0R0KP38': () => resp({ Products: [produto('C3BGK0R0KP38', true)] })
    })
    expect(await consultarProdutoPc('893913058', 'MX Unleashed')).toEqual({ pc: true, productId: 'C3BGK0R0KP38' })
  })
  it('sem pacote de PC ou sem produto: false', async () => {
    mock({ 'alternateId=XboxTitleId': () => resp({ Products: [produto('BRG51C5MWFSG', false)] }) })
    expect((await consultarProdutoPc('1', 'x')).pc).toBe(false)
    mock({ 'alternateId=XboxTitleId': () => resp({ Products: [] }), searchResults: () => resp({}) })
    expect((await consultarProdutoPc('2', 'Nada')).pc).toBe(false)
  })
  it('jogavelNoPc grava cache 1/0 e não cacheia erro de rede', async () => {
    mock({ 'alternateId=XboxTitleId': () => resp({ Products: [produto('BRG51C5MWFSG', true)] }) })
    expect(await jogavelNoPc('963097868', 'BLiNX: The Time Sweeper')).toBe(true)
    expect(ajuste('xbox:pc:963097868')).toBe('1')
    expect(ajuste('xbox:productid:963097868')).toBe('BRG51C5MWFSG')
    mock({ 'alternateId=XboxTitleId': () => resp({ Products: [] }), searchResults: () => resp({}) })
    expect(await jogavelNoPc('77', 'Nada')).toBe(false)
    expect(ajuste('xbox:pc:77')).toBe('0')
    mock({ 'alternateId=XboxTitleId': () => resp({}, 500) })
    expect(await jogavelNoPc('88', 'Erro')).toBeNull()
    expect(ajuste('xbox:pc:88')).toBeFalsy()
    // cache vence a rede
    const f = mock({})
    expect(await jogavelNoPc('77', 'Nada')).toBe(false)
    expect(f).not.toHaveBeenCalled()
  })
})

describe('filtro dos clássicos', () => {
  const base = { titleId: '1', nome: 'Jogo', aparelhos: ['PC'], tipoMidia: 'XboxOriginalGame', gamePass: false, aVenda: true, atual: 0, total: 0, gs: 0, temConquistas: false }
  it('clássico sem pacote de PC não entra; com pacote ou não consultado entra; jogo normal ignora pcReal', () => {
    expect(tituloEntra({ ...base, pcReal: false }, true)).toBe(false)
    expect(tituloEntra({ ...base, pcReal: true }, false)).toBe(true)
    expect(tituloEntra(base, false)).toBe(true)
    expect(tituloEntra({ ...base, tipoMidia: 'Xbox360Game', pcReal: false }, true)).toBe(false)
    expect(tituloEntra({ ...base, tipoMidia: 'Application', pcReal: false }, true)).toBe(true)
  })
})
