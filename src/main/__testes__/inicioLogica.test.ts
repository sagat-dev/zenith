import { describe, expect, it } from 'vitest'
import { exeDoValor, extrairValorReg, precisaRegravar } from '../inicioLogica'

const EXE = 'C:\\Users\\a\\AppData\\Local\\Programs\\Zenith\\Zenith.exe'

describe('inicioLogica', () => {
  it('extrai o valor do reg query', () => {
    const saida = `\r\nHKEY_CURRENT_USER\\Software\\Microsoft\\Windows\\CurrentVersion\\Run\r\n    Zenith    REG_SZ    "${EXE}" --escondido\r\n\r\n`
    expect(extrairValorReg(saida)).toBe(`"${EXE}" --escondido`)
    expect(extrairValorReg('')).toBeNull()
  })
  it('acha o exe com ou sem aspas', () => {
    expect(exeDoValor(`"${EXE}" --escondido`)).toBe(EXE)
    expect(exeDoValor(`${EXE} --escondido`)).toBe(EXE)
  })
  it('só regrava quando existe, difere e não é portátil', () => {
    expect(precisaRegravar(null, EXE, false)).toBe(false)
    expect(precisaRegravar(`"${EXE}" --escondido`, EXE.toUpperCase(), false)).toBe(false)
    expect(precisaRegravar(`"D:\\velho\\Zenith.exe" --escondido`, EXE, false)).toBe(true)
    expect(precisaRegravar(`"D:\\velho\\Zenith.exe" --escondido`, EXE, true)).toBe(false)
  })
})
