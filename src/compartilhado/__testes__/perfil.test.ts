import { describe, expect, it } from 'vitest'
import { idConquista, lerIdConquista, lerVitrine, MAX_FRASE, MAX_NOME, MAX_VITRINE, validarPerfil } from '../perfilTipos'

const erro = (r: ReturnType<typeof validarPerfil>) => (r.ok ? null : r.erro)

describe('validarPerfil', () => {
  it('aceita parcial e normaliza espaços', () => {
    const r = validarPerfil({ nome: '  Fulano   de Tal ', frase: ' oi ' })
    expect(r).toEqual({ ok: true, valores: { nome: 'Fulano de Tal', frase: 'oi' } })
  })
  it('nome e frase vazios são aceitos (voltam ao padrão)', () => {
    expect(validarPerfil({ nome: '', frase: '' }).ok).toBe(true)
  })
  it('recusa nome e frase grandes demais', () => {
    expect(erro(validarPerfil({ nome: 'a'.repeat(MAX_NOME + 1) }))).toMatch(/nome/)
    expect(erro(validarPerfil({ frase: 'a'.repeat(MAX_FRASE + 1) }))).toMatch(/frase/)
    expect(validarPerfil({ frase: 'a'.repeat(MAX_FRASE) }).ok).toBe(true)
  })
  it('recusa tipos errados', () => {
    expect(validarPerfil(null).ok).toBe(false)
    expect(validarPerfil([]).ok).toBe(false)
    expect(validarPerfil({ nome: 5 }).ok).toBe(false)
    expect(validarPerfil({ jogoFav: 5 }).ok).toBe(false)
  })
  it('vitrine: até 6 itens, sem repetidos, tipos válidos', () => {
    const itens = Array.from({ length: MAX_VITRINE }, (_, i) => ({ tipo: 'jogo', id: `steam:${i}` }))
    expect(validarPerfil({ vitrine: itens }).ok).toBe(true)
    expect(erro(validarPerfil({ vitrine: [...itens, { tipo: 'jogo', id: 'steam:99' }] }))).toMatch(/até 6/)
    const r = validarPerfil({ vitrine: [{ tipo: 'jogo', id: 'a' }, { tipo: 'jogo', id: 'a' }] })
    expect(r.ok && r.valores.vitrine).toHaveLength(1)
    expect(validarPerfil({ vitrine: [{ tipo: 'outro', id: 'a' }] }).ok).toBe(false)
    expect(validarPerfil({ vitrine: [{ tipo: 'jogo', id: '' }] }).ok).toBe(false)
    expect(validarPerfil({ vitrine: 'x' }).ok).toBe(false)
  })
  it('vitrine: conquista precisa do id composto', () => {
    expect(validarPerfil({ vitrine: [{ tipo: 'conquista', id: 'sem-barras' }] }).ok).toBe(false)
    expect(validarPerfil({ vitrine: [{ tipo: 'conquista', id: idConquista('steam:1', 'steam', 'ACH_1') }] }).ok).toBe(true)
  })
  it('imagens próprias só por escolherImagem; banner pode ser id de jogo ou null', () => {
    expect(validarPerfil({ banner: 'perfil_banner_1.png' }).ok).toBe(false)
    expect(validarPerfil({ avatarArquivo: 'perfil_avatar_1.png' }).ok).toBe(false)
    expect(validarPerfil({ avatarArquivo: null }).ok).toBe(true)
    expect(validarPerfil({ banner: 'steam:123' }).ok).toBe(true)
    expect(validarPerfil({ banner: null }).ok).toBe(true)
  })
})

describe('id de conquista', () => {
  it('vai e volta, inclusive com "|" no nome da API', () => {
    const id = idConquista('steam:1', 'steam', 'A|B')
    expect(lerIdConquista(id)).toEqual({ jogoId: 'steam:1', plataforma: 'steam', apiNome: 'A|B' })
  })
  it('recusa formatos quebrados', () => {
    expect(lerIdConquista('')).toBeNull()
    expect(lerIdConquista('a|b')).toBeNull()
    expect(lerIdConquista('a|b|')).toBeNull()
  })
})

describe('lerVitrine', () => {
  it('tolera JSON ruim ou ausente', () => {
    expect(lerVitrine(null)).toEqual([])
    expect(lerVitrine('{quebrado')).toEqual([])
    expect(lerVitrine('[1,2]')).toEqual([])
  })
  it('lê lista válida', () => {
    expect(lerVitrine(JSON.stringify([{ tipo: 'jogo', id: 'steam:1' }]))).toEqual([{ tipo: 'jogo', id: 'steam:1' }])
  })
})
