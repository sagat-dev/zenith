import { describe, expect, it } from 'vitest'
import { limitarPosicao, lerPosicaoGuardada } from '../../compartilhado/overlayPos'
import { acaoDoAtalhoFps } from '../../compartilhado/fps'

const tela = { w: 1920, h: 1080 }
describe('limitarPosicao', () => {
  it('mantém posição válida', () => expect(limitarPosicao({ x: 100, y: 100 }, { w: 400, h: 300 }, tela)).toEqual({ x: 100, y: 100 }))
  it('não deixa sair por baixo/direita', () => expect(limitarPosicao({ x: 5000, y: 5000 }, { w: 400, h: 300 }, tela)).toEqual({ x: 1860, y: 1020 }))
  it('não deixa subir acima do topo', () => expect(limitarPosicao({ x: 10, y: -50 }, { w: 400, h: 300 }, tela).y).toBe(0))
  it('pode sair um pouco pela esquerda mas deixa o cabeçalho', () => expect(limitarPosicao({ x: -9999, y: 0 }, { w: 400, h: 300 }, tela).x).toBe(-340))
  it('trata NaN', () => expect(limitarPosicao({ x: NaN, y: NaN }, { w: 400, h: 300 }, tela)).toEqual({ x: 0, y: 0 }))
})
describe('lerPosicaoGuardada', () => {
  it('lê e rejeita lixo', () => {
    expect(lerPosicaoGuardada('{"x":1,"y":2}')).toEqual({ x: 1, y: 2 })
    expect(lerPosicaoGuardada('lixo')).toBeNull()
    expect(lerPosicaoGuardada(null)).toBeNull()
  })
})
describe('acaoDoAtalhoFps', () => {
  const base = { helperRodando: true, hudExiste: true, hudVisivel: true, jogoAberto: true }
  it('só mostra/esconde com o HUD pronto', () => {
    expect(acaoDoAtalhoFps(base)).toBe('esconder')
    expect(acaoDoAtalhoFps({ ...base, hudVisivel: false })).toBe('mostrar')
  })
  it('sem jogo, esconder desliga o helper', () => expect(acaoDoAtalhoFps({ ...base, jogoAberto: false })).toBe('parar'))
  it('sem helper, inicia', () => expect(acaoDoAtalhoFps({ ...base, helperRodando: false, hudExiste: false })).toBe('iniciar'))
})
