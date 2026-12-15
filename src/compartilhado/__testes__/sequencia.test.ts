import { describe, expect, it } from 'vitest'
import { calcularSequencia } from '../sequencia'

const dia = (ano: number, mes: number, d: number, h = 20): number => new Date(ano, mes - 1, d, h).getTime()
const hoje = new Date(2026, 11, 15, 10) // 15/12/2026

describe('calcularSequencia', () => {
  it('sem sessões = 0', () => {
    expect(calcularSequencia([], hoje)).toEqual({ atual: 0, maior: 0 })
  })
  it('conta dias seguidos terminando hoje; várias sessões no mesmo dia valem um', () => {
    const s = calcularSequencia([dia(2026, 12, 15, 9), dia(2026, 12, 15, 22), dia(2026, 12, 14), dia(2026, 12, 13)], hoje)
    expect(s).toEqual({ atual: 3, maior: 3 })
  })
  it('hoje sem jogar ainda não quebra: conta a partir de ontem', () => {
    expect(calcularSequencia([dia(2026, 12, 14), dia(2026, 12, 13)], hoje).atual).toBe(2)
  })
  it('anteontem sem ontem quebra a sequência atual, mas a maior fica', () => {
    const s = calcularSequencia([dia(2026, 12, 13), dia(2026, 12, 12), dia(2026, 12, 11)], hoje)
    expect(s).toEqual({ atual: 0, maior: 3 })
  })
  it('maior sequência no passado e atual menor', () => {
    const s = calcularSequencia([dia(2026, 10, 1), dia(2026, 10, 2), dia(2026, 10, 3), dia(2026, 10, 4), dia(2026, 12, 15)], hoje)
    expect(s).toEqual({ atual: 1, maior: 4 })
  })
  it('atravessa virada de mês e ano', () => {
    const agora = new Date(2027, 0, 2, 12)
    const s = calcularSequencia([dia(2026, 12, 30), dia(2026, 12, 31), dia(2027, 1, 1), dia(2027, 1, 2)], agora)
    expect(s).toEqual({ atual: 4, maior: 4 })
  })
  it('ignora valores inválidos', () => {
    expect(calcularSequencia([NaN, dia(2026, 12, 15)], hoje)).toEqual({ atual: 1, maior: 1 })
  })
})
