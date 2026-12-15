import { describe, expect, it } from 'vitest'
import { itensDasNotas } from '../notasAtualizacao'

const HTML = `<p>Texto de abertura.</p><h2>Downloads</h2><ul><li><strong>Zenith-Setup.exe</strong>: instalador</li></ul>
<h2>Novidades</h2><ul><li><strong>Atualiza sozinho</strong> pelo GitHub &amp; avisa.</li><li>Botão no rodapé</li></ul>
<h2>Correções</h2><ul><li>Seletor   do favorito</li></ul><h2>Como atualizar</h2><ul><li>Baixe o Setup</li></ul>`

describe('itensDasNotas', () => {
  it('pega só novidades, melhorias e correções, em texto puro', () => {
    expect(itensDasNotas(HTML)).toEqual(['Atualiza sozinho pelo GitHub & avisa.', 'Botão no rodapé', 'Seletor do favorito'])
  })
  it('sem as seções conhecidas usa todos os itens', () => {
    expect(itensDasNotas('<ul><li>a</li><li>b</li></ul>')).toEqual(['a', 'b'])
  })
  it('aceita a forma em lista do electron-updater e limita a 8', () => {
    const muitos = '<ul>' + Array.from({ length: 12 }, (_, i) => `<li>${i}</li>`).join('') + '</ul>'
    expect(itensDasNotas([{ version: '1', note: muitos }])).toHaveLength(8)
  })
  it('vazio ou nulo dá lista vazia', () => {
    expect(itensDasNotas(null)).toEqual([])
    expect(itensDasNotas('')).toEqual([])
  })
})
