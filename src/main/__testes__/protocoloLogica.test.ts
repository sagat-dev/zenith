import { describe, expect, it } from 'vitest'
import { nomeArquivoCapa } from '../protocoloArte'
import { decidirRemovidos } from '../contas/removidos'

describe('nomeArquivoCapa (zarte://arquivo)', () => {
  it('aceita nomes normais e rejeita pastas, pontos e %xx inválido', () => {
    expect(nomeArquivoCapa('/abc123-1700000000.jpg')).toBe('abc123-1700000000.jpg')
    expect(nomeArquivoCapa('/..')).toBeNull()
    expect(nomeArquivoCapa('/.')).toBeNull()
    expect(nomeArquivoCapa('/...')).toBeNull()
    expect(nomeArquivoCapa('/%2e%2e')).toBeNull()
    expect(nomeArquivoCapa('/%E0%A4%A')).toBeNull() // decodeURIComponent lança
    expect(nomeArquivoCapa('/a/b.jpg')).toBeNull()
    expect(nomeArquivoCapa('/a%2Fb.jpg')).toBeNull()
  })
})

describe('decidirRemovidos', () => {
  it('remove só quem não veio', () => {
    expect(decidirRemovidos(['a', 'b', 'c'], new Set(['a', 'b'])).remover).toEqual(['c'])
  })
  it('lista vazia e queda enorme são ignoradas', () => {
    expect(decidirRemovidos(['a', 'b'], new Set()).ignorado).toBeTruthy()
    const antes = Array.from({ length: 20 }, (_, i) => `j${i}`)
    expect(decidirRemovidos(antes, new Set(['j0', 'j1'])).remover).toEqual([])
  })
})
