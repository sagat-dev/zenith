import { describe, expect, it } from 'vitest'
import {
  CARENCIA_ATALHO_MS, ContadorCliques, SEM_MODS, TEMPO_MAXIMO_MS, VK, WM, atalhoParaVk, atualizarMods, centroDe, decidirMouse, decidirTecla,
  deltaDe, moverCursor, tempoEsgotado, traduzirMouse, traduzirTecla, vkParaKeyCode, type EntradaTecla
} from '../entradaLogica'

describe('cursor virtual', () => {
  it('o delta é a posição do evento menos a posição real do cursor', () => {
    expect(deltaDe({ x: 1003, y: 497 }, { x: 1000, y: 500 })).toEqual({ x: 3, y: -3 })
  })
  it('começa no centro da janela', () => {
    expect(centroDe(1920, 1080)).toEqual({ x: 960, y: 540 })
  })
  it('soma o delta e divide pela escala do monitor', () => {
    expect(moverCursor({ x: 100, y: 100 }, 30, -15, 1.5, 1280, 720)).toEqual({ x: 120, y: 90 })
  })
  it('limita às bordas da janela', () => {
    expect(moverCursor({ x: 5, y: 5 }, -100, -100, 1, 800, 600)).toEqual({ x: 0, y: 0 })
    expect(moverCursor({ x: 790, y: 590 }, 500, 500, 1, 800, 600)).toEqual({ x: 799, y: 599 })
  })
  it('escala inválida vira 1', () => {
    expect(moverCursor({ x: 0, y: 0 }, 10, 10, 0, 100, 100)).toEqual({ x: 10, y: 10 })
  })
})

describe('mouse', () => {
  it('traduz mensagens e a roda com sinal', () => {
    expect(traduzirMouse(WM.MOUSEMOVE, 0)).toEqual({ tipo: 'mover' })
    expect(traduzirMouse(WM.LBUTTONDOWN, 0)).toEqual({ tipo: 'apertar', botao: 'left' })
    expect(traduzirMouse(WM.RBUTTONUP, 0)).toEqual({ tipo: 'soltar', botao: 'right' })
    expect(traduzirMouse(WM.MOUSEWHEEL, 120 << 16)).toEqual({ tipo: 'roda', deltaY: 120, deltaX: 0 })
    expect(traduzirMouse(WM.MOUSEWHEEL, (0xff88 << 16) >>> 0)).toEqual({ tipo: 'roda', deltaY: -120, deltaX: 0 })
    expect(traduzirMouse(WM.XBUTTONDOWN, 1 << 16)).toEqual({ tipo: 'outro', acao: 'apertar', botao: 'x1' })
    expect(traduzirMouse(WM.XBUTTONUP, 2 << 16)).toEqual({ tipo: 'outro', acao: 'soltar', botao: 'x2' })
    expect(traduzirMouse(0x999, 0)).toBeNull()
  })
  it('bloqueia tudo, mas deixa passar o soltar de um botão apertado antes de abrir', () => {
    const vazio = new Set<'left'>()
    expect(decidirMouse({ tipo: 'mover' }, vazio).bloquear).toBe(true)
    expect(decidirMouse({ tipo: 'apertar', botao: 'left' }, vazio)).toEqual({ bloquear: true, marcar: 'left' })
    expect(decidirMouse({ tipo: 'soltar', botao: 'left' }, vazio).bloquear).toBe(false)
    expect(decidirMouse({ tipo: 'soltar', botao: 'left' }, new Set(['left']))).toEqual({ bloquear: true, desmarcar: 'left' })
  })
  it('botão lateral: o soltar de um apertado antes de abrir passa; o apertado depois fica preso até soltar', () => {
    const vazio = new Set<'x1' | 'x2'>()
    expect(decidirMouse({ tipo: 'outro', acao: 'soltar', botao: 'x1' }, vazio).bloquear).toBe(false)
    expect(decidirMouse({ tipo: 'outro', acao: 'apertar', botao: 'x2' }, vazio)).toEqual({ bloquear: true, marcar: 'x2' })
    expect(decidirMouse({ tipo: 'outro', acao: 'soltar', botao: 'x2' }, new Set(['x2']))).toEqual({ bloquear: true, desmarcar: 'x2' })
  })
  it('conta cliques seguidos no mesmo lugar', () => {
    const c = new ContadorCliques(500, 5)
    expect(c.contar('left', 1000, 10, 10)).toBe(1)
    expect(c.contar('left', 1200, 12, 10)).toBe(2)
    expect(c.contar('left', 1300, 12, 10)).toBe(3)
    expect(c.contar('left', 2000, 12, 10)).toBe(1) // devagar
    expect(c.contar('right', 2100, 12, 10)).toBe(1) // outro botão
    expect(c.contar('right', 2200, 100, 100)).toBe(1) // longe
  })
})

describe('teclado: vk → Electron', () => {
  it('letras, números, F e especiais', () => {
    expect(vkParaKeyCode(0x41)).toBe('A')
    expect(vkParaKeyCode(0x35)).toBe('5')
    expect(vkParaKeyCode(0x70)).toBe('F1')
    expect(vkParaKeyCode(0x87)).toBe('F24')
    expect(vkParaKeyCode(0x0d)).toBe('Enter')
    expect(vkParaKeyCode(0x25)).toBe('Left')
    expect(vkParaKeyCode(0x65)).toBe('num5')
    expect(vkParaKeyCode(0xe7)).toBeNull()
  })
  it('keyDown de letra manda também o char; keyUp só o keyUp', () => {
    expect(traduzirTecla(0x41, true, SEM_MODS, 'a')).toEqual([
      { type: 'keyDown', keyCode: 'A', modifiers: [] }, { type: 'char', keyCode: 'a', modifiers: [] }
    ])
    expect(traduzirTecla(0x41, false, SEM_MODS)).toEqual([{ type: 'keyUp', keyCode: 'A', modifiers: [] }])
  })
  it('Shift entra nos modificadores; Enter vira \\r; Backspace/Tab não geram char', () => {
    const sh = { ...SEM_MODS, shift: true }
    expect(traduzirTecla(0x41, true, sh, 'A')[1]).toEqual({ type: 'char', keyCode: 'A', modifiers: ['shift'] })
    expect(traduzirTecla(VK.RETURN, true, SEM_MODS, '\r')[1]).toMatchObject({ type: 'char', keyCode: '\r' })
    expect(traduzirTecla(VK.BACK, true, SEM_MODS, '\b')).toHaveLength(1)
    expect(traduzirTecla(VK.TAB, true, SEM_MODS, '\t')).toHaveLength(1)
  })
  it('Ctrl+letra é comando (sem char); AltGr (Ctrl+Alt) produz texto', () => {
    expect(traduzirTecla(0x56, true, { ...SEM_MODS, ctrl: true }, '\x16')).toHaveLength(1)
    expect(traduzirTecla(0x51, true, { ...SEM_MODS, ctrl: true, alt: true }, '@')).toHaveLength(2)
  })
  it('tecla sem equivalente não gera nada', () => {
    expect(traduzirTecla(0xe7, true, SEM_MODS, 'x')).toEqual([])
  })
  it('modificadores esquerdo/direito acompanham o estado', () => {
    let m = atualizarMods(SEM_MODS, VK.LSHIFT, true)
    expect(m.shift).toBe(true)
    m = atualizarMods(m, VK.RCONTROL, true)
    expect(m).toMatchObject({ shift: true, ctrl: true })
    m = atualizarMods(m, VK.LSHIFT, false)
    expect(m.shift).toBe(false)
  })
})

describe('atalhoParaVk', () => {
  it('converte aceleradores', () => {
    expect(atalhoParaVk('Shift+F1')).toEqual({ vk: 0x70, mods: { ...SEM_MODS, shift: true } })
    expect(atalhoParaVk('Alt+F10')).toEqual({ vk: 0x79, mods: { ...SEM_MODS, alt: true } })
    expect(atalhoParaVk('Ctrl+Shift+K')).toEqual({ vk: 0x4b, mods: { ...SEM_MODS, ctrl: true, shift: true } })
    expect(atalhoParaVk('Control+Up')?.vk).toBe(0x26)
    expect(atalhoParaVk('Alt+Space')?.vk).toBe(0x20)
  })
  it('recusa o que não entende', () => {
    expect(atalhoParaVk('')).toBeNull()
    expect(atalhoParaVk('Foo+F1')).toBeNull()
    expect(atalhoParaVk('Alt+Banana')).toBeNull()
  })
})

describe('decidirTecla', () => {
  const overlay = atalhoParaVk('Shift+F1')!
  const outros = ['Alt+F9', 'Alt+F10', 'Alt+F12', 'Shift+F2'].map((a) => atalhoParaVk(a)!)
  const base = (extra: Partial<EntradaTecla>): EntradaTecla => ({
    vk: 0x41, descendo: true, mods: SEM_MODS, atalhoOverlay: overlay, outrosAtalhos: outros,
    bloqueadas: new Set(), agora: 100_000, abriuEm: 0, ...extra
  })

  it('tecla comum: bloqueia e repassa ao overlay', () => {
    expect(decidirTecla(base({}))).toMatchObject({ bloquear: true, repassar: true, fechar: false, marcar: true })
  })
  it('modificadores e tecla Windows passam direto (Alt+Tab precisa deles)', () => {
    expect(decidirTecla(base({ vk: VK.LMENU })).bloquear).toBe(false)
    expect(decidirTecla(base({ vk: VK.LSHIFT })).bloquear).toBe(false)
    expect(decidirTecla(base({ vk: VK.LWIN })).bloquear).toBe(false)
  })
  it('Alt+Tab, Alt+Esc e Ctrl+Esc passam', () => {
    expect(decidirTecla(base({ vk: VK.TAB, mods: { ...SEM_MODS, alt: true } })).bloquear).toBe(false)
    expect(decidirTecla(base({ vk: VK.ESCAPE, mods: { ...SEM_MODS, alt: true } })).bloquear).toBe(false)
    expect(decidirTecla(base({ vk: VK.ESCAPE, mods: { ...SEM_MODS, ctrl: true } })).bloquear).toBe(false)
  })
  it('Tab sozinho vai para o overlay', () => {
    expect(decidirTecla(base({ vk: VK.TAB })).repassar).toBe(true)
  })
  it('o atalho do overlay fecha, sem repassar', () => {
    const d = decidirTecla(base({ vk: 0x70, mods: { ...SEM_MODS, shift: true } }))
    expect(d).toMatchObject({ bloquear: true, fechar: true, repassar: false })
  })
  it('na carência o atalho do overlay (repetição da tecla que abriu) é engolido sem fechar', () => {
    const d = decidirTecla(base({ vk: 0x70, mods: { ...SEM_MODS, shift: true }, agora: CARENCIA_ATALHO_MS - 1, abriuEm: 0 }))
    expect(d).toMatchObject({ bloquear: true, fechar: false, repassar: false })
  })
  it('Esc fecha', () => {
    expect(decidirTecla(base({ vk: VK.ESCAPE }))).toMatchObject({ bloquear: true, fechar: true, repassar: false })
  })
  it('atalhos de gravar/replay/print/FPS passam para o atalho global', () => {
    expect(decidirTecla(base({ vk: 0x78, mods: { ...SEM_MODS, alt: true } })).bloquear).toBe(false) // Alt+F9
    expect(decidirTecla(base({ vk: 0x71, mods: { ...SEM_MODS, shift: true } })).bloquear).toBe(false) // Shift+F2
  })
  it('F9 sem Alt não é o atalho: vai para o overlay', () => {
    expect(decidirTecla(base({ vk: 0x78 })).repassar).toBe(true)
  })
  it('soltar: só bloqueia o que nós seguramos no apertar', () => {
    expect(decidirTecla(base({ descendo: false, bloqueadas: new Set([0x41]) }))).toMatchObject({ bloquear: true, repassar: true, desmarcar: true })
    expect(decidirTecla(base({ descendo: false })).bloquear).toBe(false) // W apertada antes de abrir: o jogo precisa ver o soltar
  })
})

describe('tempo máximo de segurança', () => {
  it('esgota em 15 min', () => {
    expect(TEMPO_MAXIMO_MS).toBe(15 * 60 * 1000)
    expect(tempoEsgotado(1000, 1000 + TEMPO_MAXIMO_MS - 1)).toBe(false)
    expect(tempoEsgotado(1000, 1000 + TEMPO_MAXIMO_MS)).toBe(true)
  })
})
