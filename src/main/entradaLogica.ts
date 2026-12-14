// Lógica PURA da captura de mouse e teclado do overlay (sem koffi, sem electron): é a parte que os testes cobrem.
// O encaixe com o Windows (hooks de baixo nível) fica em entradaOverlay.ts.

// ---- Constantes do Windows
export const WM = {
  KEYDOWN: 0x100, KEYUP: 0x101, SYSKEYDOWN: 0x104, SYSKEYUP: 0x105,
  MOUSEMOVE: 0x200, LBUTTONDOWN: 0x201, LBUTTONUP: 0x202, RBUTTONDOWN: 0x204, RBUTTONUP: 0x205,
  MBUTTONDOWN: 0x207, MBUTTONUP: 0x208, MOUSEWHEEL: 0x20a, XBUTTONDOWN: 0x20b, XBUTTONUP: 0x20c, MOUSEHWHEEL: 0x20e
} as const

export const VK = {
  BACK: 0x08, TAB: 0x09, RETURN: 0x0d, SHIFT: 0x10, CONTROL: 0x11, MENU: 0x12, CAPITAL: 0x14, ESCAPE: 0x1b, SPACE: 0x20,
  F4: 0x73, LWIN: 0x5b, RWIN: 0x5c, LSHIFT: 0xa0, RSHIFT: 0xa1, LCONTROL: 0xa2, RCONTROL: 0xa3, LMENU: 0xa4, RMENU: 0xa5
} as const

/** Tempo máximo com o overlay aberto e a entrada capturada (segurança): depois disso fecha e solta tudo. */
export const TEMPO_MAXIMO_MS = 15 * 60 * 1000
/** Logo depois de abrir, o atalho do overlay ainda pode estar apertado (repetição da tecla): não fechar nesse intervalo. */
export const CARENCIA_ATALHO_MS = 500

export function tempoEsgotado(abriuEm: number, agora: number, maximo = TEMPO_MAXIMO_MS): boolean {
  return agora - abriuEm >= maximo
}

// ---- Cursor virtual
export interface Ponto { x: number; y: number }

/** Movimento do evento = posição que o Windows calculou (pt) menos a posição real do cursor (que não anda, pois bloqueamos). */
export function deltaDe(pt: Ponto, real: Ponto): Ponto {
  return { x: pt.x - real.x, y: pt.y - real.y }
}

export function centroDe(largura: number, altura: number): Ponto {
  return { x: Math.floor(largura / 2), y: Math.floor(altura / 2) }
}

/**
 * Soma o movimento (em pixels físicos) ao cursor virtual, que vive em coordenadas da janela do overlay (DIP).
 * `escala` = fator de escala do monitor (150% = 1.5). Limita ao tamanho da janela.
 */
export function moverCursor(c: Ponto, dxFisico: number, dyFisico: number, escala: number, largura: number, altura: number): Ponto {
  const e = escala > 0 ? escala : 1
  const x = Math.min(Math.max(c.x + dxFisico / e, 0), Math.max(largura - 1, 0))
  const y = Math.min(Math.max(c.y + dyFisico / e, 0), Math.max(altura - 1, 0))
  return { x, y }
}

// ---- Mouse
export type BotaoMouse = 'left' | 'right' | 'middle'
export type BotaoLateral = 'x1' | 'x2'
export type BotaoQualquer = BotaoMouse | BotaoLateral

export type EventoMouse =
  | { tipo: 'mover' }
  | { tipo: 'apertar' | 'soltar'; botao: BotaoMouse }
  | { tipo: 'roda'; deltaY: number; deltaX: number }
  | { tipo: 'outro'; acao: 'apertar' | 'soltar'; botao: BotaoLateral } // botões laterais: bloqueia e não repassa (mas o soltar de um apertado antes de abrir passa)

/** Mensagem do mouse (WM_*) + mouseData da MSLLHOOKSTRUCT → evento. null = mensagem que não é de mouse conhecida (passa direto). */
export function traduzirMouse(msg: number, mouseData: number): EventoMouse | null {
  const delta = ((mouseData >>> 16) << 16) >> 16 // palavra alta com sinal
  switch (msg) {
    case WM.MOUSEMOVE: return { tipo: 'mover' }
    case WM.LBUTTONDOWN: return { tipo: 'apertar', botao: 'left' }
    case WM.LBUTTONUP: return { tipo: 'soltar', botao: 'left' }
    case WM.RBUTTONDOWN: return { tipo: 'apertar', botao: 'right' }
    case WM.RBUTTONUP: return { tipo: 'soltar', botao: 'right' }
    case WM.MBUTTONDOWN: return { tipo: 'apertar', botao: 'middle' }
    case WM.MBUTTONUP: return { tipo: 'soltar', botao: 'middle' }
    case WM.MOUSEWHEEL: return { tipo: 'roda', deltaY: delta, deltaX: 0 }
    case WM.MOUSEHWHEEL: return { tipo: 'roda', deltaY: 0, deltaX: delta }
    case WM.XBUTTONDOWN:
    case WM.XBUTTONUP: return { tipo: 'outro', acao: msg === WM.XBUTTONDOWN ? 'apertar' : 'soltar', botao: (mouseData >>> 16) === 2 ? 'x2' : 'x1' }
    default: return null
  }
}

/**
 * Decide se o evento é bloqueado. Soltar um botão que já estava apertado ANTES do overlay abrir passa para o jogo
 * (senão o botão ficaria preso lá). `bloqueados` = botões cujo "apertar" nós seguramos.
 */
export function decidirMouse(ev: EventoMouse, bloqueados: ReadonlySet<BotaoQualquer>): { bloquear: boolean; marcar?: BotaoQualquer; desmarcar?: BotaoQualquer } {
  if (ev.tipo === 'apertar') return { bloquear: true, marcar: ev.botao }
  if (ev.tipo === 'soltar') return bloqueados.has(ev.botao) ? { bloquear: true, desmarcar: ev.botao } : { bloquear: false }
  if (ev.tipo === 'outro') {
    if (ev.acao === 'apertar') return { bloquear: true, marcar: ev.botao }
    return bloqueados.has(ev.botao) ? { bloquear: true, desmarcar: ev.botao } : { bloquear: false }
  }
  return { bloquear: true }
}

/** Contagem de cliques seguidos (duplo clique) no mesmo botão, perto e rápido. */
export class ContadorCliques {
  private ultimo: { botao: BotaoMouse; t: number; x: number; y: number; n: number } | null = null
  constructor(private janelaMs = 500, private raio = 5) {}
  contar(botao: BotaoMouse, t: number, x: number, y: number): number {
    const u = this.ultimo
    const n = u && u.botao === botao && t - u.t <= this.janelaMs && Math.abs(x - u.x) <= this.raio && Math.abs(y - u.y) <= this.raio ? u.n + 1 : 1
    this.ultimo = { botao, t, x, y, n }
    return n
  }
}

export function modificadoresDeBotoes(apertados: ReadonlySet<BotaoMouse>): string[] {
  const m: string[] = []
  if (apertados.has('left')) m.push('leftButtonDown')
  if (apertados.has('middle')) m.push('middleButtonDown')
  if (apertados.has('right')) m.push('rightButtonDown')
  return m
}

// ---- Teclado
export interface Mods { shift: boolean; ctrl: boolean; alt: boolean; meta: boolean }
export const SEM_MODS: Mods = { shift: false, ctrl: false, alt: false, meta: false }

export function ehModificador(vk: number): boolean {
  return vk === VK.SHIFT || vk === VK.CONTROL || vk === VK.MENU || (vk >= VK.LSHIFT && vk <= VK.RMENU)
}
export function ehTeclaWindows(vk: number): boolean {
  return vk === VK.LWIN || vk === VK.RWIN
}

/** Atualiza o estado dos modificadores com um evento de tecla. Esquerda e direita contam juntas só se `ladosApertados` disser. */
export function atualizarMods(m: Mods, vk: number, descendo: boolean): Mods {
  switch (vk) {
    case VK.SHIFT: case VK.LSHIFT: case VK.RSHIFT: return { ...m, shift: descendo }
    case VK.CONTROL: case VK.LCONTROL: case VK.RCONTROL: return { ...m, ctrl: descendo }
    case VK.MENU: case VK.LMENU: case VK.RMENU: return { ...m, alt: descendo }
    case VK.LWIN: case VK.RWIN: return { ...m, meta: descendo }
    default: return m
  }
}

export function modsParaElectron(m: Mods): string[] {
  const r: string[] = []
  if (m.shift) r.push('shift')
  if (m.ctrl) r.push('control')
  if (m.alt) r.push('alt')
  if (m.meta) r.push('meta')
  return r
}

const NOMES_VK: Record<number, string> = {
  0x08: 'Backspace', 0x09: 'Tab', 0x0d: 'Enter', 0x14: 'CapsLock', 0x1b: 'Escape', 0x20: 'Space',
  0x21: 'PageUp', 0x22: 'PageDown', 0x23: 'End', 0x24: 'Home', 0x25: 'Left', 0x26: 'Up', 0x27: 'Right', 0x28: 'Down',
  0x2d: 'Insert', 0x2e: 'Delete',
  0x6a: 'nummult', 0x6b: 'numadd', 0x6d: 'numsub', 0x6e: 'numdec', 0x6f: 'numdiv',
  0xba: ';', 0xbb: '=', 0xbc: ',', 0xbd: '-', 0xbe: '.', 0xbf: '/', 0xc0: '`', 0xdb: '[', 0xdc: '\\', 0xdd: ']', 0xde: "'",
  0x10: 'Shift', 0xa0: 'Shift', 0xa1: 'Shift', 0x11: 'Control', 0xa2: 'Control', 0xa3: 'Control', 0x12: 'Alt', 0xa4: 'Alt', 0xa5: 'Alt'
}

/** vkCode do Windows → `keyCode` do sendInputEvent do Electron (null = sem equivalente: a tecla é bloqueada e não repassada). */
export function vkParaKeyCode(vk: number): string | null {
  if (vk >= 0x41 && vk <= 0x5a) return String.fromCharCode(vk)
  if (vk >= 0x30 && vk <= 0x39) return String.fromCharCode(vk)
  if (vk >= 0x60 && vk <= 0x69) return `num${vk - 0x60}`
  if (vk >= 0x70 && vk <= 0x87) return `F${vk - 0x6f}`
  return NOMES_VK[vk] ?? null
}

/** O texto que a tecla produz só entra como `char` se for imprimível (ou Enter); Backspace/Tab/Esc são ações do keyDown. */
export function charParaEnviar(texto: string | null | undefined, vk: number, mods: Mods): string | null {
  if (!texto) return null
  if (mods.ctrl && !mods.alt) return null // Ctrl+letra é comando (copiar, colar...), não texto; Ctrl+Alt é AltGr e produz texto
  if (vk === VK.RETURN) return '\r'
  const c = texto[0]
  if (c < ' ' || c === '\x7f') return null
  return texto
}

export interface EventoTecla { type: 'keyDown' | 'char' | 'keyUp'; keyCode: string; modifiers: string[] }

/** Evento de tecla do Windows → sequência de eventos do Electron (keyDown + char, ou keyUp). */
export function traduzirTecla(vk: number, descendo: boolean, mods: Mods, texto?: string | null): EventoTecla[] {
  const keyCode = vkParaKeyCode(vk)
  if (!keyCode) return []
  const modifiers = modsParaElectron(mods)
  if (!descendo) return [{ type: 'keyUp', keyCode, modifiers }]
  const eventos: EventoTecla[] = [{ type: 'keyDown', keyCode, modifiers }]
  const c = charParaEnviar(texto, vk, mods)
  if (c) eventos.push({ type: 'char', keyCode: c, modifiers })
  return eventos
}

// ---- Atalhos ("Shift+F1" → tecla do Windows)
export interface AtalhoVk { vk: number; mods: Mods }

const VK_POR_NOME: Record<string, number> = (() => {
  const r: Record<string, number> = {}
  for (const [vk, nome] of Object.entries(NOMES_VK)) {
    const n = Number(vk)
    if (ehModificador(n)) continue
    r[nome.toLowerCase()] = n
  }
  r['return'] = VK.RETURN
  r['esc'] = VK.ESCAPE
  return r
})()

/** Acelerador do Electron ("Shift+F1", "Alt+F9", "Ctrl+Shift+K") → vk + modificadores. null se não entender. */
export function atalhoParaVk(acel: string): AtalhoVk | null {
  const partes = acel.split('+').map((p) => p.trim()).filter(Boolean)
  if (partes.length === 0) return null
  const mods = { ...SEM_MODS }
  for (const p of partes.slice(0, -1)) {
    const k = p.toLowerCase()
    if (k === 'shift') mods.shift = true
    else if (k === 'ctrl' || k === 'control' || k === 'commandorcontrol' || k === 'cmdorctrl') mods.ctrl = true
    else if (k === 'alt' || k === 'option') mods.alt = true
    else if (k === 'super' || k === 'meta' || k === 'command' || k === 'cmd') mods.meta = true
    else return null
  }
  const t = partes[partes.length - 1]
  let vk: number | undefined
  if (/^[a-zA-Z]$/.test(t)) vk = t.toUpperCase().charCodeAt(0)
  else if (/^[0-9]$/.test(t)) vk = t.charCodeAt(0)
  else if (/^[Ff]([1-9]|1[0-9]|2[0-4])$/.test(t)) vk = 0x6f + Number(t.slice(1))
  else if (/^num[0-9]$/i.test(t)) vk = 0x60 + Number(t.slice(3))
  else vk = VK_POR_NOME[t.toLowerCase()]
  return vk === undefined ? null : { vk, mods }
}

export function mesmosMods(a: Mods, b: Mods): boolean {
  return a.shift === b.shift && a.ctrl === b.ctrl && a.alt === b.alt && a.meta === b.meta
}

export interface EntradaTecla {
  vk: number
  descendo: boolean
  mods: Mods // modificadores ANTES deste evento
  atalhoOverlay: AtalhoVk | null
  outrosAtalhos: readonly AtalhoVk[]
  bloqueadas: ReadonlySet<number> // teclas cujo "descer" foi seguro por nós
  agora: number
  abriuEm: number
}

export interface DecisaoTecla {
  bloquear: boolean
  repassar: boolean // manda para a página do overlay
  fechar: boolean
  marcar?: boolean // guarda vk em `bloqueadas`
  desmarcar?: boolean
}

const PASSA = { bloquear: false, repassar: false, fechar: false } as const

/**
 * Decide o que fazer com uma tecla enquanto o overlay captura a entrada.
 * - Passam direto: tecla Windows, modificadores (senão Alt+Tab quebraria), Alt+Tab/Ctrl+Esc/Alt+Esc, os atalhos de gravar/replay/print/FPS
 *   (o atalho global do Electron cuida deles) e o "soltar" de teclas que já estavam apertadas antes de abrir.
 * - Fecham o overlay (sem repassar a ninguém): o atalho do overlay e Esc.
 * - O resto é bloqueado e repassado à página do overlay.
 */
export function decidirTecla(e: EntradaTecla): DecisaoTecla {
  const { vk, descendo, mods } = e
  if (ehTeclaWindows(vk) || ehModificador(vk)) return PASSA

  if (!descendo) {
    return e.bloqueadas.has(vk) ? { bloquear: true, repassar: true, fechar: false, desmarcar: true } : PASSA
  }

  // atalhos do sistema
  if (vk === VK.TAB && mods.alt) return PASSA
  if (vk === VK.ESCAPE && (mods.alt || mods.ctrl)) return PASSA

  const seguro = { bloquear: true, fechar: false, repassar: false, marcar: true } as const
  if (e.atalhoOverlay && vk === e.atalhoOverlay.vk && mesmosMods(mods, e.atalhoOverlay.mods)) {
    // dentro da carência é só a repetição da tecla que abriu o overlay: engole sem fechar
    return e.agora - e.abriuEm < CARENCIA_ATALHO_MS ? { ...seguro } : { ...seguro, fechar: true }
  }
  if (vk === VK.ESCAPE) return { ...seguro, fechar: true }

  for (const a of e.outrosAtalhos) {
    if (vk === a.vk && mesmosMods(mods, a.mods)) return PASSA
  }
  return { bloquear: true, repassar: true, fechar: false, marcar: true }
}
