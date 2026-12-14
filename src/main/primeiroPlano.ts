// Janela em primeiro plano do Windows (koffi, user32): só LÊ qual é (o HUD de FPS mostra/esconde conforme o jogo está na frente).
// Nunca muda o foco. Se falhar, devolve null.
let fns: {
  obter: () => unknown
  pidDe: (h: unknown, pid: Uint32Array) => number
  abrir: (acesso: number, herdar: boolean, pid: number) => unknown
  nome: (h: unknown, flags: number, buf: Uint16Array, tam: Uint32Array) => boolean
  fechar: (h: unknown) => boolean
  monitorDe: (h: unknown, flags: number) => number | bigint
  retangulo: (h: unknown, r: Int32Array) => boolean
} | null | undefined

function carregar() {
  if (fns !== undefined) return fns
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi')
    const u = koffi.load('user32.dll')
    const k = koffi.load('kernel32.dll')
    fns = {
      obter: u.func('void *GetForegroundWindow()'),
      pidDe: u.func('uint32_t GetWindowThreadProcessId(void *h, _Out_ uint32_t *pid)'),
      abrir: k.func('void *OpenProcess(uint32_t access, bool inherit, uint32_t pid)'),
      nome: k.func('bool QueryFullProcessImageNameW(void *h, uint32_t flags, _Out_ uint16_t *buf, _Inout_ uint32_t *size)'),
      fechar: k.func('bool CloseHandle(void *h)'),
      monitorDe: u.func('uintptr_t MonitorFromWindow(void *h, uint32_t flags)'),
      retangulo: u.func('bool GetWindowRect(void *h, _Out_ int32_t *r)')
    }
  } catch {
    fns = null
  }
  return fns
}

// Caminho do executável da janela da frente (cache pelo último PID: chamado 2x por segundo pelo HUD de FPS).
let ultimoPid = 0
let ultimoCaminho: string | null = null
const pidBuf = new Uint32Array(1)
const nomeBuf = new Uint16Array(1024)
const tamBuf = new Uint32Array(1)
export function caminhoDaJanelaDaFrente(): string | null {
  try {
    const f = carregar()
    if (!f) return null
    const h = f.obter()
    if (!h) return null
    pidBuf[0] = 0
    f.pidDe(h, pidBuf)
    const pid = pidBuf[0]
    if (!pid) return null
    if (pid === ultimoPid) return ultimoCaminho
    const ph = f.abrir(0x1000, false, pid)
    let c: string | null = null
    if (ph) {
      try {
        tamBuf[0] = nomeBuf.length
        if (f.nome(ph, 0, nomeBuf, tamBuf)) c = Buffer.from(nomeBuf.buffer, 0, tamBuf[0] * 2).toString('utf16le')
      } finally { f.fechar(ph) }
    }
    if (c) { ultimoPid = pid; ultimoCaminho = c } // não guarda null: tenta de novo na próxima leitura
    return c
  } catch { return null }
}

/**
 * Monitor da janela em primeiro plano (o jogo): HMONITOR em decimal + um ponto dentro da janela em pixels físicos.
 * null se não houver janela, se for do próprio Zenith ou se o koffi falhar (aí o chamador usa o cursor).
 */
export function monitorDaJanelaDaFrente(): { hmonitor: string; x: number; y: number } | null {
  try {
    const f = carregar()
    if (!f) return null
    const h = f.obter()
    if (!h) return null
    pidBuf[0] = 0
    f.pidDe(h, pidBuf)
    if (!pidBuf[0] || pidBuf[0] === process.pid) return null
    const m = f.monitorDe(h, 2) // MONITOR_DEFAULTTONEAREST
    if (!m) return null
    const r = new Int32Array(4)
    if (!f.retangulo(h, r)) return null
    return { hmonitor: String(m), x: Math.round((r[0] + r[2]) / 2), y: Math.round((r[1] + r[3]) / 2) }
  } catch { return null }
}
