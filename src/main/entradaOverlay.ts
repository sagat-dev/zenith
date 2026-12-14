// Captura de mouse e teclado do Windows enquanto o overlay está aberto (hooks de baixo nível, user32 via koffi).
// Nada é injetado no jogo: o hook só IMPEDE que o jogo receba a entrada e repassa à página do overlay (sendInputEvent).
// A lógica de decisão fica em entradaLogica.ts (testada); aqui só há o encaixe com o Windows.
//
// SEGURANÇA: um hook LL ativo prende o mouse e o teclado de verdade. Por isso:
//  - os hooks são soltos ao fechar o overlay, ao destruir/esconder a janela, em before-quit/will-quit/exit,
//    em qualquer exceção do callback e depois de TEMPO_MAXIMO_MS;
//  - o callback só faz contas; todo o resto (sendInputEvent, fechar) é postado com setImmediate/setTimeout;
//  - nunca instalar em --autoteste/--medir-memoria/--gerar-icone nem nos testes.
import { app, screen, type BrowserWindow, type Display } from 'electron'
import { registrar } from './log'
import {
  ContadorCliques, SEM_MODS, TEMPO_MAXIMO_MS, WM, atalhoParaVk, atualizarMods, centroDe, decidirMouse, decidirTecla, deltaDe,
  modificadoresDeBotoes, moverCursor, traduzirMouse, traduzirTecla,
  type AtalhoVk, type BotaoMouse, type BotaoQualquer, type Mods, type Ponto
} from './entradaLogica'

const WH_KEYBOARD_LL = 13
const WH_MOUSE_LL = 14
const MODOS_SEM_JANELA = ['--autoteste', '--medir-memoria', '--gerar-icone']

export interface AlvoEntrada {
  win: BrowserWindow
  display: Display
  /** acelerador do overlay (ex. "Shift+F1") e dos outros atalhos globais, que continuam passando para o Electron */
  atalhoOverlay: string
  outrosAtalhos: string[]
  /** fecha o overlay (chamado fora do callback) */
  fechar: () => void
}

interface Api {
  koffi: any // eslint-disable-line @typescript-eslint/no-explicit-any
  SetWindowsHookExW: (id: number, cb: unknown, hmod: unknown, thread: number) => unknown
  UnhookWindowsHookEx: (h: unknown) => boolean
  CallNextHookEx: (h: unknown, n: number, w: number | bigint, l: unknown) => number | bigint
  GetModuleHandleW: (n: null) => unknown
  GetCursorPos: (p: Ponto) => boolean
  SetCursorPos: (x: number, y: number) => boolean
  ClipCursor: (r: null) => boolean
  GetAsyncKeyState: (vk: number) => number
  GetKeyState: (vk: number) => number
  GetForegroundWindow: () => unknown
  GetWindowThreadProcessId: (h: unknown, pid: unknown) => number
  GetKeyboardLayout: (t: number) => unknown
  ToUnicodeEx: (vk: number, scan: number, estado: Uint8Array, out: Uint16Array, n: number, flags: number, hkl: unknown) => number
  MSLL: unknown
  KBD: unknown
  Proc: unknown
}

let api: Api | null | undefined

function carregarApi(): Api | null {
  if (api !== undefined) return api
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi')
    const u = koffi.load('user32.dll')
    const k = koffi.load('kernel32.dll')
    const ponto = koffi.struct('ZEntradaPonto', { x: 'int32', y: 'int32' })
    const MSLL = koffi.struct('ZEntradaMSLL', { x: 'int32', y: 'int32', mouseData: 'uint32', flags: 'uint32', time: 'uint32', extra: 'uintptr_t' })
    const KBD = koffi.struct('ZEntradaKBD', { vk: 'uint32', scan: 'uint32', flags: 'uint32', time: 'uint32', extra: 'uintptr_t' })
    const Proc = koffi.proto('intptr_t __stdcall ZEntradaProc(int nCode, uintptr_t wParam, void *lParam)')
    void ponto
    api = {
      koffi, MSLL, KBD, Proc,
      SetWindowsHookExW: u.func('void *SetWindowsHookExW(int idHook, ZEntradaProc *lpfn, void *hmod, uint32 dwThreadId)'),
      UnhookWindowsHookEx: u.func('bool UnhookWindowsHookEx(void *hhk)'),
      CallNextHookEx: u.func('intptr_t CallNextHookEx(void *hhk, int nCode, uintptr_t wParam, void *lParam)'),
      GetModuleHandleW: k.func('void *GetModuleHandleW(const char16_t *nome)'),
      GetCursorPos: u.func('bool GetCursorPos(_Out_ ZEntradaPonto *p)'),
      SetCursorPos: u.func('bool SetCursorPos(int x, int y)'),
      ClipCursor: u.func('bool ClipCursor(void *r)'),
      GetAsyncKeyState: u.func('int16 GetAsyncKeyState(int vk)'),
      GetKeyState: u.func('int16 GetKeyState(int vk)'),
      GetForegroundWindow: u.func('void *GetForegroundWindow()'),
      GetWindowThreadProcessId: u.func('uint32 GetWindowThreadProcessId(void *h, _Out_ uint32 *pid)'),
      GetKeyboardLayout: u.func('void *GetKeyboardLayout(uint32 t)'),
      ToUnicodeEx: u.func('int ToUnicodeEx(uint32 vk, uint32 scan, const uint8_t *estado, _Out_ uint16_t *out, int n, uint32 flags, void *hkl)')
    } as Api
  } catch (e) {
    registrar('entrada: koffi indisponível', e)
    api = null
  }
  return api
}

// ---- Estado da captura (um único overlay por vez)
interface Sessao {
  alvo: AlvoEntrada
  hookMouse: unknown
  hookTeclado: unknown
  cbMouse: unknown
  cbTeclado: unknown
  abriuEm: number
  largura: number
  altura: number
  escala: number
  origem: Ponto // onde o cursor real estava (volta para lá ao soltar)
  cursor: Ponto
  mods: Mods
  atalhoOverlay: AtalhoVk | null
  outrosAtalhos: AtalhoVk[]
  teclasBloqueadas: Set<number>
  botoesBloqueados: Set<BotaoQualquer>
  botoesApertados: Set<BotaoMouse>
  cliques: ContadorCliques
  fila: (() => void)[]
  movePendente: boolean
  temporizador: NodeJS.Timeout | null
  ativa: boolean
  /** ouvintes da janela (removidos ao soltar, para não acumular a cada abertura) */
  aoFechada: (() => void) | null
  aoEscondida: (() => void) | null
}

let sessao: Sessao | null = null
let ganchosDeSaida = false

/** O overlay acabou de carregar: manda de novo onde está o cursor virtual (a 1ª mensagem pode ter chegado antes da página). */
export function reenviarCursor(): void {
  if (sessao?.ativa) enviarCursor(sessao)
}

export function capturaAtiva(): boolean {
  return !!sessao?.ativa
}

function semJanela(): boolean {
  return MODOS_SEM_JANELA.some((m) => process.argv.includes(m)) || process.env.ZENITH_SEM_CAPTURA === '1'
}

/** Solta os hooks AGORA (síncrono, seguro de chamar várias vezes). */
export function pararCaptura(motivo = 'fechar'): void {
  const s = sessao
  if (!s) return
  sessao = null
  s.ativa = false // os callbacks que ainda chegarem só passam adiante
  if (s.temporizador) clearTimeout(s.temporizador)
  try {
    if (!s.alvo.win.isDestroyed()) {
      if (s.aoFechada) s.alvo.win.removeListener('closed', s.aoFechada)
      if (s.aoEscondida) s.alvo.win.removeListener('hide', s.aoEscondida)
    }
  } catch { /* janela já foi */ }
  s.aoFechada = s.aoEscondida = null
  const a = api
  if (a) {
    try { if (s.hookMouse) a.UnhookWindowsHookEx(s.hookMouse) } catch { /* já solto */ }
    try { if (s.hookTeclado) a.UnhookWindowsHookEx(s.hookTeclado) } catch { /* já solto */ }
    try { a.SetCursorPos(s.origem.x, s.origem.y) } catch { /* sem cursor */ }
    // o registro dos callbacks só pode ser desfeito depois que o Windows não os chama mais
    setTimeout(() => {
      try { if (s.cbMouse) a.koffi.unregister(s.cbMouse) } catch { /* ok */ }
      try { if (s.cbTeclado) a.koffi.unregister(s.cbTeclado) } catch { /* ok */ }
    }, 500)
  }
  registrar(`entrada: hooks soltos (${motivo})`)
  try { if (!s.alvo.win.isDestroyed()) s.alvo.win.webContents.send('overlay:cursor', { ativo: false, x: 0, y: 0 }) } catch { /* janela já foi */ }
}

function ligarGanchosDeSaida(): void {
  if (ganchosDeSaida) return
  ganchosDeSaida = true
  app.on('before-quit', () => pararCaptura('before-quit'))
  app.on('will-quit', () => pararCaptura('will-quit'))
  process.on('exit', () => pararCaptura('exit'))
}

/** Roda a fila de trabalho (sendInputEvent etc.) fora do callback do hook. */
function agendar(s: Sessao, f: () => void): void {
  s.fila.push(f)
  if (s.fila.length > 1) return
  setImmediate(() => {
    const trabalho = s.fila.splice(0)
    for (const t of trabalho) {
      if (!s.ativa) break
      try { t() } catch (e) { registrar('entrada: erro ao repassar', e) }
    }
  })
}

function enviar(s: Sessao, ev: Electron.MouseInputEvent | Electron.MouseWheelInputEvent | Electron.KeyboardInputEvent): void {
  const wc = s.alvo.win.webContents
  if (!s.alvo.win.isDestroyed() && !wc.isDestroyed()) wc.sendInputEvent(ev)
}

function enviarCursor(s: Sessao): void {
  if (s.alvo.win.isDestroyed()) return
  s.alvo.win.webContents.send('overlay:cursor', { ativo: true, x: s.cursor.x, y: s.cursor.y })
}

function textoDaTecla(a: Api, vk: number, scan: number, mods: Mods): string | null {
  try {
    const estado = new Uint8Array(256)
    if (mods.shift) { estado[0x10] = 0x80 }
    if (mods.ctrl) { estado[0x11] = 0x80 }
    if (mods.alt) { estado[0x12] = 0x80 }
    if (a.GetKeyState(0x14) & 1) estado[0x14] = 1
    const pid = [0]
    const tid = a.GetWindowThreadProcessId(a.GetForegroundWindow(), pid)
    const hkl = a.GetKeyboardLayout(tid)
    const out = new Uint16Array(8)
    // flag 4: não mexe no estado de teclas mortas do teclado (Windows 10 1607+)
    const n = a.ToUnicodeEx(vk, scan, estado, out, 8, 4, hkl)
    return n > 0 ? String.fromCharCode(...out.subarray(0, n)) : null
  } catch {
    return null
  }
}

function movimentoMouse(a: Api, s: Sessao, x: number, y: number): void {
  const real: Ponto = { x: 0, y: 0 }
  a.GetCursorPos(real)
  const d = deltaDe({ x, y }, real)
  if (d.x === 0 && d.y === 0) return
  s.cursor = moverCursor(s.cursor, d.x, d.y, s.escala, s.largura, s.altura)
  if (s.movePendente) return
  s.movePendente = true
  // junta os movimentos (o mouse chega a 1000/s): no máximo ~125 envios por segundo
  setTimeout(() => {
    s.movePendente = false
    if (!s.ativa) return
    try {
      enviar(s, { type: 'mouseMove', x: Math.round(s.cursor.x), y: Math.round(s.cursor.y), modifiers: modificadoresDeBotoes(s.botoesApertados) as never })
      enviarCursor(s)
    } catch (e) { registrar('entrada: erro no movimento', e) }
  }, 8)
}

function aoMouse(a: Api, s: Sessao, wParam: number, lParam: unknown): boolean {
  const info = a.koffi.decode(lParam, a.MSLL) as { x: number; y: number; mouseData: number }
  const ev = traduzirMouse(Number(wParam), info.mouseData)
  if (!ev) return false
  const dec = decidirMouse(ev, s.botoesBloqueados)
  if (dec.marcar) s.botoesBloqueados.add(dec.marcar)
  if (dec.desmarcar) s.botoesBloqueados.delete(dec.desmarcar)
  if (!dec.bloquear) {
    if (ev.tipo === 'soltar') s.botoesApertados.delete(ev.botao)
    return false
  }
  if (ev.tipo === 'mover') {
    movimentoMouse(a, s, info.x, info.y)
  } else if (ev.tipo === 'apertar' || ev.tipo === 'soltar') {
    const apertou = ev.tipo === 'apertar'
    if (apertou) s.botoesApertados.add(ev.botao); else s.botoesApertados.delete(ev.botao)
    const t = Date.now()
    const x = Math.round(s.cursor.x), y = Math.round(s.cursor.y)
    const n = apertou ? s.cliques.contar(ev.botao, t, x, y) : 1
    // O Chromium só considera o botão apertado se o evento trouxer o modificador (sem ele o pointerdown
    // chega com buttons=0 e setPointerCapture falha: arrastar painel não funcionava).
    const mods = modificadoresDeBotoes(s.botoesApertados) as never
    agendar(s, () => enviar(s, { type: apertou ? 'mouseDown' : 'mouseUp', x, y, button: ev.botao, clickCount: n, modifiers: mods }))
  } else if (ev.tipo === 'roda') {
    const x = Math.round(s.cursor.x), y = Math.round(s.cursor.y)
    agendar(s, () => enviar(s, {
      type: 'mouseWheel', x, y, deltaX: ev.deltaX, deltaY: ev.deltaY,
      wheelTicksX: ev.deltaX / 120, wheelTicksY: ev.deltaY / 120
    }))
  }
  return true
}

function aoTeclado(a: Api, s: Sessao, wParam: number, lParam: unknown): boolean {
  const info = a.koffi.decode(lParam, a.KBD) as { vk: number; scan: number }
  const w = Number(wParam)
  const descendo = w === WM.KEYDOWN || w === WM.SYSKEYDOWN
  const subindo = w === WM.KEYUP || w === WM.SYSKEYUP
  if (!descendo && !subindo) return false
  const antes = s.mods
  s.mods = atualizarMods(antes, info.vk, descendo)
  const dec = decidirTecla({
    vk: info.vk, descendo, mods: antes, atalhoOverlay: s.atalhoOverlay, outrosAtalhos: s.outrosAtalhos,
    bloqueadas: s.teclasBloqueadas, agora: Date.now(), abriuEm: s.abriuEm
  })
  if (dec.marcar) s.teclasBloqueadas.add(info.vk)
  if (dec.desmarcar) s.teclasBloqueadas.delete(info.vk)
  if (dec.fechar) setImmediate(() => { try { s.alvo.fechar() } catch (e) { registrar('entrada: erro ao fechar', e) } })
  if (dec.repassar) {
    const mods = s.mods
    agendar(s, () => {
      const texto = descendo ? textoDaTecla(a, info.vk, info.scan, mods) : null
      for (const ev of traduzirTecla(info.vk, descendo, mods, texto)) enviar(s, ev as Electron.KeyboardInputEvent)
    })
  }
  return dec.bloquear
}

/**
 * Instala os hooks. Devolve false se não deu (então o overlay funciona sem captura, só com cliques).
 * NÃO chamar em testes: prende o mouse e o teclado reais.
 */
export function iniciarCaptura(alvo: AlvoEntrada): boolean {
  if (semJanela() || process.platform !== 'win32') return false
  pararCaptura('reinício')
  const a = carregarApi()
  if (!a) return false
  ligarGanchosDeSaida()

  const b = alvo.win.getBounds()
  const mods: Mods = {
    ...SEM_MODS,
    shift: (a.GetAsyncKeyState(0x10) & 0x8000) !== 0,
    ctrl: (a.GetAsyncKeyState(0x11) & 0x8000) !== 0,
    alt: (a.GetAsyncKeyState(0x12) & 0x8000) !== 0
  }
  const origem: Ponto = { x: 0, y: 0 }
  try { a.GetCursorPos(origem) } catch { /* segue */ }

  const s: Sessao = {
    alvo, hookMouse: null, hookTeclado: null, cbMouse: null, cbTeclado: null,
    abriuEm: Date.now(), largura: b.width, altura: b.height, escala: alvo.display.scaleFactor || 1, origem,
    cursor: centroDe(b.width, b.height), mods,
    atalhoOverlay: atalhoParaVk(alvo.atalhoOverlay), outrosAtalhos: alvo.outrosAtalhos.map(atalhoParaVk).filter((x): x is AtalhoVk => !!x),
    teclasBloqueadas: new Set(), botoesBloqueados: new Set(), botoesApertados: new Set(),
    cliques: new ContadorCliques(), fila: [], movePendente: false, temporizador: null, ativa: true, aoFechada: null, aoEscondida: null
  }

  // Qualquer exceção solta tudo e deixa passar (o hook nunca pode travar a entrada do usuário).
  const proteger = (tipo: 'mouse' | 'teclado') => (nCode: number, wParam: number, lParam: unknown): number | bigint => {
    const hook = tipo === 'mouse' ? s.hookMouse : s.hookTeclado
    try {
      if (s.ativa && nCode >= 0) {
        const bloqueou = tipo === 'mouse' ? aoMouse(a, s, wParam, lParam) : aoTeclado(a, s, wParam, lParam)
        if (bloqueou) return 1
      }
    } catch (e) {
      s.ativa = false
      // solta a captura E fecha o overlay (senão ele ficaria aberto, sem receber mouse nem teclado)
      setImmediate(() => {
        registrar('entrada: erro no hook, soltando', e)
        pararCaptura('exceção')
        try { alvo.fechar() } catch { /* ok */ }
      })
    }
    return a.CallNextHookEx(hook, nCode, wParam, lParam)
  }

  try {
    s.cbMouse = a.koffi.register(proteger('mouse'), a.koffi.pointer(a.Proc))
    s.cbTeclado = a.koffi.register(proteger('teclado'), a.koffi.pointer(a.Proc))
    const hmod = a.GetModuleHandleW(null)
    sessao = s // antes dos hooks: pararCaptura precisa achá-los se algo falhar no meio
    s.hookMouse = a.SetWindowsHookExW(WH_MOUSE_LL, s.cbMouse, hmod, 0)
    s.hookTeclado = a.SetWindowsHookExW(WH_KEYBOARD_LL, s.cbTeclado, hmod, 0)
    if (!s.hookMouse || !s.hookTeclado) throw new Error('SetWindowsHookExW não devolveu o hook')
  } catch (e) {
    registrar('entrada: não consegui instalar os hooks', e)
    pararCaptura('falha ao instalar')
    return false
  }

  // Solta o cursor preso pelo jogo (ClipCursor) e o põe no centro, longe das bordas, para o delta nunca ser cortado.
  try {
    a.ClipCursor(null)
    const c = screen.dipToScreenPoint({ x: Math.round(b.x + b.width / 2), y: Math.round(b.y + b.height / 2) })
    a.SetCursorPos(c.x, c.y)
  } catch { /* só atrapalha o delta nas bordas */ }

  s.temporizador = setTimeout(() => {
    registrar('entrada: tempo máximo, fechando o overlay')
    try { alvo.fechar() } finally { pararCaptura('tempo máximo') }
  }, TEMPO_MAXIMO_MS)

  s.aoFechada = () => { if (sessao === s) pararCaptura('janela destruída') }
  s.aoEscondida = () => { if (sessao === s) pararCaptura('janela escondida') }
  alvo.win.once('closed', s.aoFechada)
  alvo.win.once('hide', s.aoEscondida)
  enviarCursor(s)
  registrar('entrada: hooks instalados')
  return true
}
