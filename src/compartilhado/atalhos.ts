// Atalhos do overlay: conversão de teclas em aceleradores do Electron e validação (usado no main e na interface).
import type { AtalhosOverlay } from './tipos'

export const ATALHOS_PADRAO: AtalhosOverlay = {
  overlay: 'Shift+F1',
  gravar: 'Alt+F9',
  replay: 'Alt+F10',
  print: 'Alt+F12',
  fps: 'Shift+F2'
}

export const NOMES_ATALHOS: Record<keyof AtalhosOverlay, string> = {
  overlay: 'Abrir e fechar o overlay',
  gravar: 'Começar e parar a gravação',
  replay: 'Salvar os últimos 30 s',
  print: 'Tirar um print',
  fps: 'Mostrar o contador de FPS'
}

export interface TeclaLike {
  key: string
  code?: string
  shiftKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  metaKey?: boolean
}

const NOMES_CODE: Record<string, string> = {
  Space: 'Space', Enter: 'Return', NumpadEnter: 'Return', Tab: 'Tab', Backspace: 'Backspace', Delete: 'Delete', Insert: 'Insert',
  Home: 'Home', End: 'End', PageUp: 'PageUp', PageDown: 'PageDown',
  ArrowUp: 'Up', ArrowDown: 'Down', ArrowLeft: 'Left', ArrowRight: 'Right',
  Minus: '-', Equal: '=', Comma: ',', Period: '.', Slash: '/', Semicolon: ';', Quote: "'", Backquote: '`',
  BracketLeft: '[', BracketRight: ']', Backslash: '\\',
  NumpadAdd: 'numadd', NumpadSubtract: 'numsub', NumpadMultiply: 'nummult', NumpadDivide: 'numdiv', NumpadDecimal: 'numdec'
}

const SO_MODIFICADOR = new Set(['Shift', 'Control', 'Alt', 'Meta', 'AltGraph', 'OS'])

/** Nome da tecla principal no padrão do Electron, ou null se não for aceita. */
function teclaPrincipal(t: TeclaLike): string | null {
  const code = t.code ?? ''
  let m = /^Key([A-Z])$/.exec(code)
  if (m) return m[1]
  m = /^Digit([0-9])$/.exec(code)
  if (m) return m[1]
  m = /^Numpad([0-9])$/.exec(code)
  if (m) return `num${m[1]}`
  if (/^F([1-9]|1[0-9]|2[0-4])$/.test(code)) return code
  if (NOMES_CODE[code]) return NOMES_CODE[code]
  // sem `code` (testes ou teclados estranhos): usa a letra/número de `key`
  if (!code) {
    if (/^[a-zA-Z0-9]$/.test(t.key)) return t.key.toUpperCase()
    if (/^F([1-9]|1[0-9]|2[0-4])$/.test(t.key)) return t.key
    if (t.key === ' ') return 'Space'
  }
  return null
}

/**
 * KeyboardEvent → acelerador do Electron ("Shift+F1"). Devolve null enquanto só há modificadores ou a tecla não é aceita.
 * Teclas que não são F1–F24 exigem pelo menos um modificador (senão o atalho global roubaria a tecla de tudo).
 */
export function aceleradorDeTecla(t: TeclaLike): string | null {
  if (SO_MODIFICADOR.has(t.key)) return null
  const tecla = teclaPrincipal(t)
  if (!tecla) return null
  const partes: string[] = []
  if (t.ctrlKey) partes.push('Ctrl')
  if (t.altKey) partes.push('Alt')
  if (t.shiftKey) partes.push('Shift')
  if (t.metaKey) partes.push('Super')
  if (partes.length === 0 && !/^F\d+$/.test(tecla)) return null
  return [...partes, tecla].join('+')
}

const norm = (a: string): string => a.replace(/\s+/g, '').toLowerCase().replace('control', 'ctrl').replace('commandorcontrol', 'ctrl').replace('cmdorctrl', 'ctrl')

/** Erro em PT-BR se `acel` já é de outra ação (ou vazio); null se estiver livre. */
export function validarDuplicado(qual: keyof AtalhosOverlay, acel: string, atuais: AtalhosOverlay): string | null {
  if (!acel.trim()) return 'Escolha uma combinação de teclas'
  for (const k of Object.keys(atuais) as (keyof AtalhosOverlay)[]) {
    if (k !== qual && norm(atuais[k]) === norm(acel)) return `Esse atalho já está em "${NOMES_ATALHOS[k]}"`
  }
  return null
}
