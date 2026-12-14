// Contador de FPS (HUD). Lê o ADLX da AMD por um processo auxiliar (helper.ts), sem injetar nada no jogo e sem permissão especial.
// O helper e a janela do HUD só existem com o contador ligado E um jogo aberto (ou forçado pelo atalho): economia de RAM.
import { BrowserWindow, app, ipcMain, screen } from 'electron'
import { spawn, type ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { join, sep } from 'path'
import { ajuste, definirAjuste } from '../banco'
import { aoSessoesMudarem, caminhoEhDeJogoAberto, sessoesAtivas } from '../vigia'
import { caminhoDaJanelaDaFrente } from '../primeiroPlano'
import { mostrarAviso } from '../overlay'
import { CANTO_PADRAO, HUD_ALTURA, HUD_LARGURA, acaoDoAtalhoFps, eCanto, lerLinhaHelper, posicaoHud } from '../../compartilhado/fps'
import { DLL_ADLX } from './adlx'
import { registrar } from '../log'
import type { CantoFps, DadosFps, EstadoFps } from '../../compartilhado/tipos'

type Carregar = (win: BrowserWindow, pagina: 'index' | 'overlay' | 'captura', hash?: string) => Promise<void>

let carregarPagina: Carregar | null = null
let filho: ChildProcess | null = null
let hud: BrowserWindow | null = null
let ultimo: DadosFps | null = null
let motivo: string | undefined // preenchido quando o helper diz que não dá (sem placa AMD, driver antigo...)
let forcado = false // ligado pelo atalho: roda mesmo sem jogo aberto
let escondidoPeloAtalho = false // HUD existe (helper rodando) mas ele escondeu com o atalho
let falhas = 0
let religar: NodeJS.Timeout | null = null
let saindo = false
let recriarHud = false // o leitor caiu com o HUD visível: o HUD volta junto com o leitor novo

const caminhoDll = (): string => join(process.env.SystemRoot || 'C:\\Windows', 'System32', DLL_ADLX)

function caminhoHelper(): string {
  // O build coloca o helper ao lado do index.js do main (out/main/fpsHelper.js); empacotado vem de app.asar.unpacked.
  return join(__dirname, 'fpsHelper.js').replace('app.asar' + sep, 'app.asar.unpacked' + sep)
}

const ligado = (): boolean => ajuste('fps:ligado') === '1'
const canto = (): CantoFps => { const c = ajuste('fps:canto'); return eCanto(c) ? c : CANTO_PADRAO }

export function estadoFps(): EstadoFps {
  const temDll = existsSync(caminhoDll())
  return {
    disponivel: temDll && !motivo,
    motivo: !temDll ? 'Não achei o driver da AMD (amdadlx64.dll). O contador precisa de uma placa AMD com o driver instalado.' : motivo,
    ligado: ligado(),
    canto: canto(),
    rodando: !!filho && !!hud && !hud.isDestroyed() && !escondidoPeloAtalho
  }
}

function avisarMudanca(): void {
  const e = estadoFps()
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed() && w !== hud) w.webContents.send('fps:mudou', e)
}

// ---- HUD
function posicionar(win: BrowserWindow): void {
  const b = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds
  const p = posicaoHud(canto(), b)
  win.setBounds({ x: p.x, y: p.y, width: HUD_LARGURA, height: HUD_ALTURA })
}

function criarHud(): void {
  if (!carregarPagina || (hud && !hud.isDestroyed())) return
  const win = new BrowserWindow({
    frame: false, transparent: true, backgroundColor: '#00000000', skipTaskbar: true, resizable: false, show: false, hasShadow: false,
    alwaysOnTop: true, focusable: false, width: HUD_LARGURA, height: HUD_ALTURA,
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false, contextIsolation: true }
  })
  hud = win
  win.setAlwaysOnTop(true, 'screen-saver')
  win.setIgnoreMouseEvents(true)
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  posicionar(win)
  win.on('closed', () => { if (hud === win) hud = null })
  void carregarPagina(win, 'overlay', 'fps').then(() => {
    if (win.isDestroyed()) return
    if (ultimo) win.webContents.send('fps:dados', ultimo)
    if (!escondidoPeloAtalho) win.showInactive()
    manterNoTopo(win)
    registrar('fps: HUD pronto', escondidoPeloAtalho ? '(escondido)' : '(visível)')
  }).catch((e) => {
    registrar('fps: HUD não carregou', e)
    if (!win.isDestroyed()) win.destroy()
    if (hud === win) hud = null
  })
}

// O HUD nasce quando o jogo é detectado, antes da janela do jogo existir; jogos em tela cheia
// (ex. GTA IV) ficam por cima dele ao abrir. Reafirma o "sempre no topo" a cada 2 s enquanto visível.
let relogioTopo: NodeJS.Timeout | null = null
function manterNoTopo(win: BrowserWindow): void {
  if (relogioTopo) clearInterval(relogioTopo)
  relogioTopo = setInterval(() => {
    if (win.isDestroyed()) { if (relogioTopo) clearInterval(relogioTopo); relogioTopo = null; return }
    if (!win.isVisible()) return
    win.setAlwaysOnTop(true, 'screen-saver')
    win.moveTop()
  }, 2000)
  relogioTopo.unref()
}

function destruirHud(): void {
  if (relogioTopo) { clearInterval(relogioTopo); relogioTopo = null }
  const w = hud
  hud = null
  if (w && !w.isDestroyed()) w.destroy()
}

/** O HUD só fica visível com o jogo na frente (pedido dele: trocar de janela esconde o contador). */
function seguirJogo(win: BrowserWindow): void {
  if (escondidoPeloAtalho) return
  const jogoNaFrente = caminhoEhDeJogoAberto(caminhoDaJanelaDaFrente())
  if (jogoNaFrente && !win.isVisible()) { win.setAlwaysOnTop(true, 'screen-saver'); win.showInactive(); win.moveTop() }
  else if (!jogoNaFrente && win.isVisible()) win.hide()
}

// ---- helper
function iniciarHelper(): void {
  if (filho || saindo) return
  const f = spawn(process.execPath, [caminhoHelper(), '--intervalo', '500'], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true, stdio: ['pipe', 'pipe', 'ignore']
  })
  filho = f
  registrar('fps: leitor iniciado')
  if (recriarHud) { recriarHud = false; criarHud() }
  // O HUD NÃO nasce aqui: só no 1º Shift+F2 (alternarFps). O leitor já roda com o jogo, então o número está pronto.
  let resto = ''
  f.stdout!.setEncoding('utf8')
  f.stdout!.on('data', (txt: string) => {
    resto += txt
    let i: number
    while ((i = resto.indexOf('\n')) >= 0) {
      const linha = resto.slice(0, i)
      resto = resto.slice(i + 1)
      const l = lerLinhaHelper(linha)
      if (!l || filho !== f) continue
      if (l.tipo === 'pronto') { falhas = 0; registrar('fps: driver pronto'); avisarMudanca() }
      else if (l.tipo === 'erro') { motivo = l.erro; falhas = 99; registrar('fps: erro do leitor', l.erro) }
      else {
        ultimo = l.dados
        // escondido: não manda dados nem consulta a janela da frente (nada a atualizar)
        if (!escondidoPeloAtalho && hud && !hud.isDestroyed() && !hud.webContents.isLoading()) {
          hud.webContents.send('fps:dados', l.dados)
          seguirJogo(hud)
        }
      }
    }
  })
  f.on('error', (e) => { motivo = 'Não consegui abrir o leitor do contador: ' + e.message; falhas = 99 })
  f.on('exit', (codigo) => {
    registrar('fps: leitor saiu', codigo)
    // o leitor antigo (já substituído) saindo não pode derrubar o HUD e o leitor novos
    if (filho !== f) return
    filho = null
    recriarHud = !!hud && !hud.isDestroyed() && !escondidoPeloAtalho
    destruirHud()
    ultimo = null
    if (saindo) return
    if (!motivo && deveRodar()) {
      // caiu sem explicar (driver instável): tenta de novo algumas vezes
      if (++falhas > 3) motivo = 'O driver da AMD parou de responder ao contador.'
      else religar = setTimeout(avaliar, 3000)
    }
    avisarMudanca()
  })
}

function pararHelper(): void {
  if (religar) { clearTimeout(religar); religar = null }
  const f = filho
  filho = null
  if (f) { try { f.kill() } catch { /* já saiu */ } }
  destruirHud()
  ultimo = null
  escondidoPeloAtalho = false
}

function deveRodar(): boolean {
  return ligado() && (forcado || sessoesAtivas().length > 0)
}

function avaliar(): void {
  religar = null
  if (saindo) return
  if (deveRodar() && existsSync(caminhoDll())) {
    if (!motivo) iniciarHelper()
  } else {
    pararHelper()
  }
  avisarMudanca()
}

export function pararFps(): void {
  pararHelper()
  avisarMudanca()
}

/** Chamar uma vez, com a função `carregar` de index.ts (passada por parâmetro para evitar import circular). */
export function iniciarFps(carregar: Carregar): void {
  carregarPagina = carregar
  aoSessoesMudarem((s) => {
    if (s.length === 0) forcado = false
    // Jogo novo: prepara o leitor escondido (pedido dele: o contador só aparece com o Shift+F2).
    if (s.length > 0 && !filho) escondidoPeloAtalho = !forcado
    avaliar()
  })
  app.on('before-quit', () => { saindo = true; pararHelper() })
  avaliar()
}

/** Atalho: com o HUD já criado só mostra/esconde (instantâneo); senão cria na hora com "—" e inicia o helper. */
export function alternarFps(): void {
  // leitor rodando (nasceu com o jogo) mas sem HUD ainda: é o 1º Shift+F2, cria o HUD agora com o número já pronto
  if (filho && (!hud || hud.isDestroyed())) {
    escondidoPeloAtalho = false
    criarHud()
    avisarMudanca()
    mostrarAviso('Contador de FPS ligado')
    return
  }
  const acao = acaoDoAtalhoFps({ helperRodando: !!filho, hudExiste: !!hud && !hud.isDestroyed(), hudVisivel: !escondidoPeloAtalho, jogoAberto: sessoesAtivas().length > 0 })
  if (acao === 'mostrar' || acao === 'esconder') {
    escondidoPeloAtalho = acao === 'esconder'
    if (hud && !hud.isDestroyed()) {
      if (escondidoPeloAtalho) hud.hide()
      else {
        if (ultimo && !hud.webContents.isLoading()) hud.webContents.send('fps:dados', ultimo)
        hud.setAlwaysOnTop(true, 'screen-saver'); hud.showInactive(); hud.moveTop()
      }
    }
    avisarMudanca()
    mostrarAviso(escondidoPeloAtalho ? 'Contador de FPS escondido' : 'Contador de FPS ligado')
    return
  }
  if (acao === 'parar') {
    forcado = false
    pararHelper()
    avisarMudanca()
    mostrarAviso('Contador de FPS desligado')
    return
  }
  motivo = undefined; falhas = 0
  forcado = true
  escondidoPeloAtalho = false
  definirAjuste('fps:ligado', '1')
  avaliar()
  if (filho && (!hud || hud.isDestroyed())) criarHud()
  if (!existsSync(caminhoDll())) mostrarAviso('Contador de FPS indisponível: sem driver da AMD')
  else mostrarAviso('Contador de FPS ligado')
}

export function definirAjusteFps(chave: string, valor: string): EstadoFps {
  if (chave === 'ligado') {
    definirAjuste('fps:ligado', valor === '1' ? '1' : '0')
    if (valor === '1') { motivo = undefined; falhas = 0 } else forcado = false
  } else if (chave === 'canto' && eCanto(valor)) {
    definirAjuste('fps:canto', valor)
    if (hud && !hud.isDestroyed()) posicionar(hud)
  }
  avaliar()
  return estadoFps()
}

export function registrarIpcFps(): void {
  ipcMain.handle('fps:estado', () => estadoFps())
  ipcMain.handle('fps:definir', (_e, chave: string, valor: string) => definirAjusteFps(String(chave), String(valor)))
}
