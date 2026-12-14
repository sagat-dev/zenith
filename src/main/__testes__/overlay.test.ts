import { describe, expect, it } from 'vitest'
import { ATALHOS_PADRAO, aceleradorDeTecla, validarDuplicado } from '../../compartilhado/atalhos'

describe('aceleradorDeTecla', () => {
  it('converte combinações comuns', () => {
    expect(aceleradorDeTecla({ key: 'F1', code: 'F1', shiftKey: true })).toBe('Shift+F1')
    expect(aceleradorDeTecla({ key: 'F9', code: 'F9', altKey: true })).toBe('Alt+F9')
    expect(aceleradorDeTecla({ key: 'k', code: 'KeyK', ctrlKey: true, shiftKey: true })).toBe('Ctrl+Shift+K')
    expect(aceleradorDeTecla({ key: '1', code: 'Digit1', altKey: true })).toBe('Alt+1')
    expect(aceleradorDeTecla({ key: 'ArrowUp', code: 'ArrowUp', ctrlKey: true })).toBe('Ctrl+Up')
  })
  it('F-keys valem sozinhas; letras exigem modificador', () => {
    expect(aceleradorDeTecla({ key: 'F8', code: 'F8' })).toBe('F8')
    expect(aceleradorDeTecla({ key: 'a', code: 'KeyA' })).toBeNull()
  })
  it('só modificador não é atalho', () => {
    expect(aceleradorDeTecla({ key: 'Shift', code: 'ShiftLeft', shiftKey: true })).toBeNull()
    expect(aceleradorDeTecla({ key: 'Control', code: 'ControlLeft', ctrlKey: true })).toBeNull()
  })
})

describe('validarDuplicado', () => {
  it('aceita o próprio atalho e livres', () => {
    expect(validarDuplicado('overlay', 'Shift+F1', ATALHOS_PADRAO)).toBeNull()
    expect(validarDuplicado('overlay', 'Ctrl+F2', ATALHOS_PADRAO)).toBeNull()
  })
  it('recusa repetido em outra ação, ignorando caixa e espaços', () => {
    expect(validarDuplicado('print', 'alt + f9', ATALHOS_PADRAO)).toMatch(/já está/)
    expect(validarDuplicado('print', 'Control+F2', { ...ATALHOS_PADRAO, gravar: 'Ctrl+F2' })).toMatch(/já está/)
  })
  it('recusa vazio', () => {
    expect(validarDuplicado('print', '', ATALHOS_PADRAO)).toBeTruthy()
  })
})
