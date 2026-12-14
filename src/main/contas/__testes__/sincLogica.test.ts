import { describe, expect, it } from 'vitest'
import { idsParaBuscar, reduzirItem } from '../epic'
import { precisaResincGog } from '../gog'

describe('Epic: cache do catálogo', () => {
  it('só busca ids novos ou vencidos', () => {
    const agora = 10 * 24 * 3600_000
    const cache = { a: { em: agora - 1000, item: null }, b: { em: agora - 8 * 24 * 3600_000, item: null } }
    expect(idsParaBuscar([{ catalogItemId: 'a' }, { catalogItemId: 'b' }, { catalogItemId: 'c' }, { catalogItemId: 'c' }], cache, agora).sort()).toEqual(['b', 'c'])
  })
  it('reduz o item guardando só o que o Zenith usa', () => {
    const r = reduzirItem({ title: 'T', keyImages: [{ type: 'DieselGameBoxTall', url: 'u' }, { type: 'Outro', url: 'x' }], categories: [{ path: 'games' }], mainGameItem: { id: 1 }, lixo: 1 })
    expect(r).toEqual({ title: 'T', keyImages: [{ type: 'DieselGameBoxTall', url: 'u' }], categories: [{ path: 'games' }], mainGameItem: true, mainGameItemList: undefined })
  })
})

describe('GOG: quando reconsultar conquistas', () => {
  const agora = 100 * 24 * 3600_000
  it('pula quem foi sincronizado há menos de 24 h (e quem não tem conquistas, por 7 dias), exceto forçado', () => {
    expect(precisaResincGog({ conquistas_sinc_em: agora - 3600_000, tem_conquistas: 1 }, false, agora)).toBe(false)
    expect(precisaResincGog({ conquistas_sinc_em: agora - 25 * 3600_000, tem_conquistas: 1 }, false, agora)).toBe(true)
    expect(precisaResincGog({ conquistas_sinc_em: agora - 3 * 24 * 3600_000, tem_conquistas: 0 }, false, agora)).toBe(false)
    expect(precisaResincGog({ conquistas_sinc_em: agora - 8 * 24 * 3600_000, tem_conquistas: 0 }, false, agora)).toBe(true)
    expect(precisaResincGog({ conquistas_sinc_em: agora - 1000, tem_conquistas: 1 }, true, agora)).toBe(true)
    expect(precisaResincGog({ conquistas_sinc_em: null, tem_conquistas: null }, false, agora)).toBe(true)
  })
})
