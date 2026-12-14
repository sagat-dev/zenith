// Overlay por cima do jogo (tipo Shift+Tab da Steam), sem injetar nada no jogo: é só uma janela transparente
// sempre-no-topo do próprio Zenith, então não mexe em anticheat. Em tela cheia EXCLUSIVA ela não aparece (use janela sem bordas).
import { BrowserWindow, globalShortcut, ipcMain, screen, app } from 'electron'
import { join } from 'path'
import { ajuste, definirAjuste } from './banco'
import { ATALHOS_PADRAO, validarDuplicado } from '../compartilhado/atalhos'
import type { AtalhosOverlay } from '../compartilhado/tipos'
import { iniciarCaptura, pararCaptura, reenviarCursor } from './entradaOverlay'
import { registrar } from './log'

type Carregar = (win: BrowserWindow, pagina: 'index' | 'overlay' | 'captura', hash?: string) => Promise<void>

// `carregar` vem por parâmetro (iniciarOverlay) porque index.ts importa este arquivo: importar de volta seria circular.
let carregarPagina: Carregar | null = null
let janela: BrowserWindow | null = null
let atalhos: AtalhosOverlay = { ...ATALHOS_PADRAO }
let registrados: Partial<Record<keyof AtalhosOverlay, string>> = {}

const CHAVES: (keyof AtalhosOverlay)[] = ['overlay', 'gravar', 'replay', 'print', 'fps']

function lerAtalhos(): AtalhosOverlay {
  const r = { ...ATALHOS_PADRAO }
  for (const k of CHAVES) r[k] = ajuste(`overlay:atalho:${k}`) || ATALHOS_PADRAO[k]
  return r
}

function opcoesJanela(extra: Electron.BrowserWindowConstructorOptions): Electron.BrowserWindowConstructorOptions {
  return {
    frame: false, transparent: true, backgroundColor: '#00000000', skipTaskbar: true, resizable: false,
    show: false, hasShadow: false, alwaysOnTop: true,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false, contextIsolation: true },
    ...extra
  }
}

/** Se a página do overlay morrer ou não carregar com os hooks ativos, o mouse e o teclado ficariam presos: esconde e destrói. */
function derrubarOverlay(win: BrowserWindow, motivo: string): void {
  registrar(`overlay: ${motivo}, fechando`)
  if (janela === win) esconderOverlay() // solta os hooks primeiro
  else pararCaptura(motivo)
  if (!win.isDestroyed()) win.destroy()
  if (janela === win) janela = null
}

function criarJanela(): BrowserWindow {
  const win = new BrowserWindow(opcoesJanela({ focusable: false }))
  win.setAlwaysOnTop(true, 'screen-saver')
  carregarPagina!(win, 'overlay').catch((e: Error) => derrubarOverlay(win, `a página não carregou (${e.message})`))
  win.webContents.on('render-process-gone', (_e, d) => derrubarOverlay(win, `a página caiu (${d.reason})`))
  win.webContents.on('did-fail-load', (_e, codigo, desc, _url, principal) => {
    if (principal && codigo !== -3) derrubarOverlay(win, `falha ao carregar (${desc})`) // -3 = navegação abortada
  })
  win.on('closed', () => { pararCaptura('janela destruída'); if (janela === win) janela = null })
  return win
}

function monitorDoCursor(): Electron.Rectangle {
  return screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds
}

export function overlayVisivel(): boolean {
  return !!janela && !janela.isDestroyed() && janela.isVisible()
}

export function mostrarOverlay(): void {
  if (!carregarPagina) return
  if (relogioDestruir) { clearTimeout(relogioDestruir); relogioDestruir = null }
  if (!janela || janela.isDestroyed()) janela = criarJanela()
  const win = janela
  win.setBounds(monitorDoCursor())
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  // NÃO ativa a janela: jogos em tela cheia (ex. GTA IV) saem da tela quando perdem o foco.
  // Mouse e teclado vêm por hooks do Windows (entradaOverlay.ts): o jogo deixa de recebê-los e o overlay os recebe por
  // sendInputEvent. Se o hook não instalar (ou estiver desligado), os cliques ainda funcionam (WS_EX_NOACTIVATE) e o Esc vira atalho global.
  win.showInactive()
  const capturando = capturarEntradaLigado() && iniciarCaptura({
    win, display: screen.getDisplayNearestPoint(screen.getCursorScreenPoint()),
    atalhoOverlay: atalhos.overlay, outrosAtalhos: CHAVES.filter((k) => k !== 'overlay').map((k) => atalhos[k]),
    fechar: esconderOverlay
  })
  if (!capturando) registrarEsc()
  const avisar = () => { win.webContents.send('overlay:mostrou'); reenviarCursor() }
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', avisar)
  else avisar()
}

// A janela do overlay só existe enquanto é usada: depois de fechada ela é destruída em 30 s
// (abrir de novo nesse intervalo reaproveita; libera o processo do renderer, ~100 MB).
const DESTRUIR_DEPOIS_MS = 30_000
let relogioDestruir: NodeJS.Timeout | null = null

/** Ajuste "Usar mouse e teclado no overlay" (padrão ligado). */
export function capturarEntradaLigado(): boolean {
  return ajuste('overlay:capturar_entrada') !== '0'
}

// Esc fecha o overlay mesmo sem foco (como no Shift+Tab da Steam, o Esc fica com o overlay enquanto ele está aberto).
let escRegistrado = false
function registrarEsc(): void {
  if (escRegistrado) return
  try { escRegistrado = globalShortcut.register('Escape', () => esconderOverlay()) } catch { escRegistrado = false }
}
function soltarEsc(): void {
  if (!escRegistrado) return
  try { globalShortcut.unregister('Escape') } catch { /* já solto */ }
  escRegistrado = false
}

export function esconderOverlay(): void {
  if (!janela || janela.isDestroyed()) return
  pararCaptura('overlay fechado') // primeiro: nunca deixar o hook ativo
  soltarEsc()
  janela.hide()
  if (relogioDestruir) clearTimeout(relogioDestruir)
  const win = janela
  relogioDestruir = setTimeout(() => {
    relogioDestruir = null
    if (!win.isDestroyed() && !win.isVisible()) win.destroy()
    if (janela === win) janela = null
  }, DESTRUIR_DEPOIS_MS)
}

export function alternarOverlay(): void {
  if (overlayVisivel()) esconderOverlay()
  else mostrarOverlay()
}

// ---- Aviso curto (toast) mesmo com o overlay fechado: UMA janela pequena, sem foco e sem cliques, reaproveitada
// (o texto muda pelo hash; nunca ativa: focusable:false + showInactive). Destruída depois de 30 s sem uso.
let toast: BrowserWindow | null = null
let toastPronto: Promise<void> | null = null
let relogioToast: NodeJS.Timeout | null = null
let relogioDestruirToast: NodeJS.Timeout | null = null
let ordemToast = 0

function janelaAuxiliar(largura: number, altura: number, hash: string): { win: BrowserWindow; pronto: Promise<void> } {
  const win = new BrowserWindow(opcoesJanela({ focusable: false, width: largura, height: altura }))
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setIgnoreMouseEvents(true)
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  const pronto = carregarPagina!(win, 'overlay', hash).catch((e: Error) => {
    if (!win.isDestroyed()) win.destroy() // não deixa janela vazia para trás
    throw e
  })
  return { win, pronto }
}

function trocarHash(win: BrowserWindow, hash: string): Promise<unknown> {
  return win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(hash)}`)
}

export function mostrarAviso(texto: string): void {
  if (!carregarPagina) return
  const minha = ++ordemToast
  if (relogioToast) clearTimeout(relogioToast)
  if (relogioDestruirToast) clearTimeout(relogioDestruirToast)
  if (!toast || toast.isDestroyed()) {
    const { win, pronto } = janelaAuxiliar(340, 72, 'aviso/')
    toast = win
    toastPronto = pronto
    win.once('closed', () => { if (toast === win) { toast = null; toastPronto = null } })
  }
  const win = toast
  // O tempo de 2,5 s só começa a contar quando o aviso aparece (antes ele podia sumir ainda carregando).
  void toastPronto!.then(async () => {
    if (win.isDestroyed() || minha !== ordemToast) return
    await trocarHash(win, `#aviso/${encodeURIComponent(texto)}`)
    if (win.isDestroyed() || minha !== ordemToast) return
    const b = monitorDoCursor()
    win.setBounds({ x: b.x + b.width - 340 - 24, y: b.y + 24, width: 340, height: 72 })
    win.showInactive()
    relogioToast = setTimeout(() => { if (!win.isDestroyed()) win.hide() }, 2500)
    relogioDestruirToast = setTimeout(() => { if (!win.isDestroyed()) win.destroy() }, 30_000)
  }).catch(() => { if (toast === win) { toast = null; toastPronto = null } })
}

// ---- Indicador fixo "● Gravando 00:12" enquanto grava (canto superior direito, sem foco e sem cliques):
// uma janela persistente só durante a gravação.
let indicador: BrowserWindow | null = null
let indicadorDesde: number | undefined

export function indicadorGravacao(gravando: boolean, desde?: number): void {
  if (!gravando) {
    if (indicador && !indicador.isDestroyed()) indicador.destroy()
    indicador = null
    indicadorDesde = undefined
    return
  }
  if (!carregarPagina) return
  const inicio = desde ?? Date.now()
  if (indicador && !indicador.isDestroyed() && indicadorDesde === inicio) return
  indicadorDesde = inicio
  if (indicador && !indicador.isDestroyed()) { void trocarHash(indicador, `#rec/${inicio}`).catch(() => undefined); return }
  const b = monitorDoCursor()
  const largura = 150, altura = 40
  const { win, pronto } = janelaAuxiliar(largura, altura, `rec/${inicio}`)
  win.setBounds({ x: b.x + b.width - largura - 16, y: b.y + 16, width: largura, height: altura })
  indicador = win
  win.once('closed', () => { if (indicador === win) { indicador = null; indicadorDesde = undefined } })
  pronto.then(() => { if (!win.isDestroyed()) win.showInactive() }).catch(() => { if (indicador === win) { indicador = null; indicadorDesde = undefined } })
}

// ---- Atalhos globais
type ResultadoObs = { ok: boolean; erro?: string; arquivo?: string }

const acaoAtiva = new Set<string>()

async function acaoObs(qual: 'gravar' | 'replay' | 'print'): Promise<void> {
  // Alt+F9 duplo / tecla repetindo: enquanto a ação anterior não terminou, ignora (sem aviso)
  if (acaoAtiva.has(qual)) return
  acaoAtiva.add(qual)
  try {
    if (qual === 'gravar' && !indicador) mostrarAviso('Começando a gravar…')
    const obs = await import('./gravacao')
    const r: ResultadoObs = qual === 'gravar' ? await obs.alternarGravacao() : qual === 'replay' ? await obs.salvarReplay() : await obs.print()
    if (!r.ok) return mostrarAviso(r.erro || 'Não deu certo')
    mostrarAviso(qual === 'gravar' ? (r.arquivo ? 'Gravação salva' : 'Gravando') : qual === 'replay' ? 'Replay salvo' : 'Print salvo')
  } catch (e) {
    mostrarAviso(e instanceof Error ? e.message : 'Erro no OBS')
  } finally {
    acaoAtiva.delete(qual)
  }
}

function acaoDe(qual: keyof AtalhosOverlay): () => void {
  if (qual === 'fps') return () => void import('./fps').then((m) => m.alternarFps()).catch(() => undefined)
  return qual === 'overlay' ? alternarOverlay : () => void acaoObs(qual)
}

function registrarUm(qual: keyof AtalhosOverlay, acel: string): boolean {
  try {
    const ok = globalShortcut.register(acel, acaoDe(qual))
    if (ok) registrados[qual] = acel
    return ok
  } catch {
    return false
  }
}

function desregistrarUm(qual: keyof AtalhosOverlay): void {
  const a = registrados[qual]
  if (a) { try { globalShortcut.unregister(a) } catch { /* já solto */ } }
  delete registrados[qual]
}

export function atalhosAtuais(): AtalhosOverlay {
  return { ...atalhos }
}

/** Troca um atalho: valida repetição e se o Windows/outro programa já usa; em caso de erro mantém o anterior. */
export function definirAtalho(qual: keyof AtalhosOverlay, acel: string): { ok: boolean; erro?: string; atalhos: AtalhosOverlay } {
  if (!CHAVES.includes(qual)) return { ok: false, erro: 'Ação desconhecida', atalhos: atalhos }
  acel = acel.trim()
  const dup = validarDuplicado(qual, acel, atalhos)
  if (dup) return { ok: false, erro: dup, atalhos: { ...atalhos } }
  if (acel === atalhos[qual] && registrados[qual]) return { ok: true, atalhos: { ...atalhos } }
  const anterior = atalhos[qual]
  desregistrarUm(qual)
  if (!registrarUm(qual, acel)) {
    // volta o antigo
    if (anterior) registrarUm(qual, anterior)
    return { ok: false, erro: 'Esse atalho já é usado por outro programa', atalhos: { ...atalhos } }
  }
  atalhos = { ...atalhos, [qual]: acel }
  definirAjuste(`overlay:atalho:${qual}`, acel)
  return { ok: true, atalhos: { ...atalhos } }
}

/**
 * Chamar uma vez, depois que o banco abriu e a janela principal existe.
 * `carregar` é a função de index.ts (`carregar(win, 'overlay', hash)`), passada por parâmetro para evitar import circular.
 */
export function iniciarOverlay(carregar: Carregar): void {
  carregarPagina = carregar
  atalhos = lerAtalhos()
  for (const k of CHAVES) {
    if (!registrarUm(k, atalhos[k])) console.warn(`[overlay] atalho ${atalhos[k]} (${k}) já está em uso`)
  }
  app.on('will-quit', () => {
    pararCaptura('will-quit')
    globalShortcut.unregisterAll()
    registrados = {}
  })
}

export function registrarIpcOverlay(): void {
  ipcMain.on('overlay:fechar', () => esconderOverlay())
  ipcMain.handle('overlay:capturarEntrada', () => capturarEntradaLigado())
  ipcMain.handle('overlay:definirCapturarEntrada', (_e, ligado: boolean) => {
    definirAjuste('overlay:capturar_entrada', ligado ? '1' : '0')
    if (!ligado) pararCaptura('ajuste desligado')
    return capturarEntradaLigado()
  })
  ipcMain.handle('overlay:atalhos', () => atalhosAtuais())
  ipcMain.handle('overlay:definirAtalho', (_e, qual: keyof AtalhosOverlay, acel: string) => definirAtalho(qual, acel))
}
