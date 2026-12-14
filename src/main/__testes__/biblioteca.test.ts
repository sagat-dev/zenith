import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { abrirBanco, consultar, executar } from '../banco'
import { DETECTORES, __limparPendencias, atualizarBiblioteca, decidirDesinstalacao } from '../biblioteca'
import type { Detector, JogoDetectado } from '../lojas/tipos'

const jogo = (loja: string, n: string, extra: Partial<JogoDetectado> = {}): JogoDetectado => ({
  id: `${loja}:${n}`, loja: loja as any, idNaLoja: n, nome: n, instalado: true, pasta: `C:\\${loja}\\${n}`, ...extra
})
let lojas: Record<string, () => Promise<JogoDetectado[]>>
const original = [...DETECTORES]

beforeAll(async () => {
  await abrirBanco(':memory:')
})
beforeEach(() => {
  __limparPendencias()
  executar('DELETE FROM jogos')
  lojas = {}
  const falsos: Detector[] = ['steam', 'xbox'].map((l) => ({ loja: l as any, detectar: () => lojas[l]() }))
  DETECTORES.splice(0, DETECTORES.length, ...falsos)
})

describe('decidirDesinstalacao', () => {
  it('0 depois de N>0 só vale na 2ª vez seguida', () => {
    expect(decidirDesinstalacao(5, 0, false)).toBe('aguardar')
    expect(decidirDesinstalacao(5, 0, true)).toBe('aplicar')
    expect(decidirDesinstalacao(5, 2, false)).toBe('aplicar')
    expect(decidirDesinstalacao(0, 0, false)).toBe('aplicar')
  })
})

describe('atualizarBiblioteca', () => {
  it('2ª rodada igual não muda nada (nem visto_em), e uma mudança real aparece', async () => {
    lojas.steam = async () => [jogo('steam', 'A'), jogo('steam', 'B')]
    lojas.xbox = async () => []
    expect((await atualizarBiblioteca()).mudou).toBe(true)
    const v1 = consultar<{ visto_em: number }>("SELECT visto_em FROM jogos WHERE id = 'steam:A'")[0].visto_em
    await new Promise((r) => setTimeout(r, 5))
    expect((await atualizarBiblioteca()).mudou).toBe(false)
    expect(consultar<{ visto_em: number }>("SELECT visto_em FROM jogos WHERE id = 'steam:A'")[0].visto_em).toBe(v1)
    lojas.steam = async () => [jogo('steam', 'A', { pasta: 'C:\\outra' }), jogo('steam', 'B')]
    expect((await atualizarBiblioteca()).mudou).toBe(true)
  })

  it('loja que falha não é marcada como desinstalada', async () => {
    lojas.steam = async () => [jogo('steam', 'A')]
    lojas.xbox = async () => [jogo('xbox', 'X')]
    await atualizarBiblioteca()
    lojas.xbox = async () => { throw new Error('powershell: timeout') }
    const r = await atualizarBiblioteca()
    expect(r.erros[0]).toMatch(/xbox/)
    expect(consultar('SELECT id FROM jogos WHERE instalado = 1')).toHaveLength(2)
  })

  it('loja com N>0 que vem com 0 espera a 2ª confirmação', async () => {
    lojas.steam = async () => [jogo('steam', 'A')]
    lojas.xbox = async () => []
    await atualizarBiblioteca()
    lojas.steam = async () => []
    await atualizarBiblioteca()
    expect(consultar('SELECT id FROM jogos WHERE instalado = 1')).toHaveLength(1) // ainda não marcou
    await atualizarBiblioteca()
    expect(consultar('SELECT id FROM jogos WHERE instalado = 1')).toHaveLength(0)
  })

  it('modo leve não roda os detectores caros dentro do intervalo', async () => {
    let chamadasXbox = 0
    lojas.steam = async () => [jogo('steam', 'A')]
    lojas.xbox = async () => { chamadasXbox++; return [] }
    await atualizarBiblioteca({ leve: true }) // 1ª vez: roda (nunca rodou)
    await atualizarBiblioteca({ leve: true })
    await atualizarBiblioteca({ leve: true })
    expect(chamadasXbox).toBe(1)
    await atualizarBiblioteca() // completa: roda
    expect(chamadasXbox).toBe(2)
  })
})

afterAllRestaurar()
function afterAllRestaurar(): void {
  // DETECTORES é um array compartilhado; devolve o original ao fim do arquivo
  import('vitest').then(({ afterAll }) => afterAll(() => DETECTORES.splice(0, DETECTORES.length, ...original)))
}
