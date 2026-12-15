import { app, BrowserWindow, ipcMain } from 'electron'

// Memória (o Zenith fica o dia todo na bandeja): `gc` exposto só para o main liberar memória ao esconder;
// BackForwardCache/Translate/OptimizationHints não servem a um app de uma página só.
app.commandLine.appendSwitch('js-flags', '--expose-gc')
app.commandLine.appendSwitch('disable-features', 'BackForwardCache,Translate,OptimizationHints,MediaRouter,SpareRendererForSitePerProcess')
import { join } from 'path'
import { executarAutoteste, pastaAutoteste } from './autoteste'
import { executarMedicao } from './medirMemoria'
import { gerarIcone } from './icone'
import { abrirBanco, salvarJa } from './banco'
import { atualizarTudo, avisarTodos, registrarIpc, sincronizarComAviso } from './ipc'
import { algumaConta, conectarSteam, sincronizarContas, ultimaSincContas } from './contas/gestor'
import { registrarEsquemaArte, registrarProtocoloArte } from './protocoloArte'

registrarEsquemaArte()
import { vigiarErros } from './log'
vigiarErros()
import { iniciarVigia, pararVigia } from './vigia'
import { corrigirInicioComWindows, criarBandeja, fecharVaiParaBandeja, irParaBandeja, ligarFechar, minimizarPorJogo, mostrar, registrarIpcBandeja } from './bandeja'
import { iniciarOverlay, registrarIpcOverlay } from './overlay'
import { iniciarFps, registrarIpcFps } from './fps'
import { registrarIpcObs } from './ipcObs'
import { registrarIpcPerfil } from './ipcPerfil'
import { iniciarAtualizador } from './atualizador'
import { iniciarGravador, pararGravador } from './gravador/motor'
import { abrirUri } from './abrirUri'

const AUTOTESTE = process.argv.includes('--autoteste')
const GERAR_ICONE = process.argv.includes('--gerar-icone')
const MEDIR = process.argv.includes('--medir-memoria')
const DEV_URL = process.env['ELECTRON_RENDERER_URL']
const CONECTAR_STEAM = process.argv.includes('--conectar-steam')

// Uma instância só (trava logo no topo, antes de registrar IPC e abrir banco): abrir de novo traz a janela existente.
// Os modos internos de teste/conexão não disputam a trava.
const SEM_TRAVA = AUTOTESTE || GERAR_ICONE || MEDIR || CONECTAR_STEAM
const OUTRA_INSTANCIA = !SEM_TRAVA && !app.requestSingleInstanceLock()
if (OUTRA_INSTANCIA) app.quit()

export const ICONE_APP = join(__dirname, '../../assets/icon.ico')

export function urlDaPagina(pagina: 'index' | 'overlay' | 'captura', hash = ''): { url?: string; file?: string; hash?: string } {
  if (DEV_URL) return { url: `${DEV_URL}/${pagina}.html${hash ? '#' + hash : ''}` }
  return { file: join(__dirname, `../renderer/${pagina}.html`), hash }
}

export function carregar(win: BrowserWindow, pagina: 'index' | 'overlay' | 'captura', hash = ''): Promise<void> {
  const alvo = urlDaPagina(pagina, hash)
  return alvo.url ? win.loadURL(alvo.url) : win.loadFile(alvo.file!, { hash: alvo.hash })
}

export function criarJanelaPrincipal(oculta = false): BrowserWindow {
  const win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    frame: false,
    show: false,
    backgroundColor: '#0B0C0F',
    icon: ICONE_APP,
    title: 'Zenith',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false
    }
  })
  if (!oculta) win.once('ready-to-show', () => win.show())
  win.on('maximize', () => win.webContents.send('janela:estado', { maximizada: true }))
  win.on('unmaximize', () => win.webContents.send('janela:estado', { maximizada: false }))
  win.webContents.setWindowOpenHandler(({ url }) => {
    abrirUri(url).catch(() => undefined) // só esquemas da allowlist
    return { action: 'deny' }
  })
  // A janela nunca navega para fora do app (links externos abrem no navegador pelo handler acima).
  win.webContents.on('will-navigate', (e, url) => {
    const interno = DEV_URL ? url.startsWith(DEV_URL) : url.startsWith('file:')
    if (!interno) {
      e.preventDefault()
      if (/^https?:/i.test(url)) abrirUri(url).catch(() => undefined)
    }
  })
  return win
}

// A janela principal só existe enquanto está aberta: ir para a bandeja a DESTRÓI (libera o renderer) e
// abrir de novo pela bandeja / segunda instância a recria. Quem precisa dela usa `janelaPrincipal()` (pode ser null).
let principal: BrowserWindow | null = null
export const janelaPrincipal = (): BrowserWindow | null => (principal && !principal.isDestroyed() ? principal : null)
let ultimoFoco = 0
let jaAbriuJanela = false

export async function abrirJanelaPrincipal(oculta = false): Promise<BrowserWindow> {
  const atual = janelaPrincipal()
  if (atual) {
    if (!oculta) mostrar(atual)
    return atual
  }
  const win = criarJanelaPrincipal(oculta)
  principal = win
  ligarFechar(win)
  win.on('closed', () => { if (principal === win) principal = null })
  // Detecta as lojas de novo quando a janela volta ao foco (ex.: depois de instalar pela Steam).
  win.on('focus', () => {
    if (Date.now() - ultimoFoco > 15_000) void atualizarTudo()
    ultimoFoco = Date.now()
  })
  // Recriada (voltou da bandeja) = volta para a última tela; 1ª janela do processo = Biblioteca.
  const hash = jaAbriuJanela ? 'voltar' : ''
  jaAbriuJanela = true
  await carregar(win, 'index', hash)
  return win
}

/** Vigia dos jogos: sessão nova (jogo abriu, por qualquer meio) tira o Zenith da frente. */
function iniciarVigiaDaJanela(): void {
  let jogosConhecidos = new Set<string>()
  iniciarVigia((ativas) => {
    avisarTodos('sessoes:mudou', ativas)
    if (ativas.some((a) => !jogosConhecidos.has(a.jogoId))) minimizarPorJogo(janelaPrincipal())
    jogosConhecidos = new Set(ativas.map((a) => a.jogoId))
  })
}

ipcMain.on('janela:minimizar', (e) => BrowserWindow.fromWebContents(e.sender)?.minimize())
ipcMain.on('janela:maximizar', (e) => {
  const w = BrowserWindow.fromWebContents(e.sender)
  if (!w) return
  if (w.isMaximized()) w.unmaximize()
  else w.maximize()
})
ipcMain.on('janela:fechar', (e) => BrowserWindow.fromWebContents(e.sender)?.close())
ipcMain.handle('janela:maximizada', (e) => BrowserWindow.fromWebContents(e.sender)?.isMaximized() ?? false)

app.whenReady().then(async () => {
  if (OUTRA_INSTANCIA) return
  if (GERAR_ICONE) {
    await gerarIcone()
    app.quit()
    return
  }
  registrarIpc()
  registrarIpcBandeja()
  registrarIpcOverlay()
  registrarIpcFps()
  registrarIpcObs()
  registrarIpcPerfil(carregar)
  iniciarAtualizador(!SEM_TRAVA)
  registrarProtocoloArte()
  // Modo interno: conecta a Steam no banco real sem abrir janela (chave só por variável de ambiente).
  if (CONECTAR_STEAM) {
    await abrirBanco()
    await atualizarTudo()
    const r = await conectarSteam(process.env.ZENITH_STEAM_KEY ?? '')
    if (r.ok) await sincronizarContas({})
    salvarJa()
    console.log(r.ok ? 'steam conectada e sincronizada' : `falhou: ${r.erro}`)
    app.exit(r.ok ? 0 : 1)
    return
  }
  if (AUTOTESTE) {
    // Banco separado, para o teste não mexer nos dados de verdade.
    await abrirBanco(process.env.ZENITH_AUTOTESTE_DB || join(pastaAutoteste(), 'zenith_teste.db'))
    const ok = await executarAutoteste()
    app.exit(ok ? 0 : 1)
    return
  }
  if (MEDIR) {
    // Mede a RAM: banco separado, sem bandeja, janela principal carregada oculta, resto como no uso normal.
    await abrirBanco(join(pastaAutoteste(), 'zenith_medir.db'))
    const win = await abrirJanelaPrincipal(true)
    iniciarOverlay(carregar)
    iniciarVigiaDaJanela()
    iniciarGravador(carregar)
    await atualizarTudo()
    await executarMedicao(() => irParaBandeja(win))
    app.exit(0)
    return
  }
  await abrirBanco()
  // --escondido = aberto junto com o Windows: começa só na bandeja, sem janela (nem renderer) até ele abrir.
  const escondido = process.argv.includes('--escondido')
  void corrigirInicioComWindows()
  criarBandeja(() => void abrirJanelaPrincipal(), ICONE_APP)
  app.on('second-instance', () => void abrirJanelaPrincipal())
  if (!escondido) await abrirJanelaPrincipal()
  iniciarOverlay(carregar)
  iniciarVigiaDaJanela()
  iniciarGravador(carregar)
  iniciarFps(carregar)
  await atualizarTudo()
  // Sincroniza as contas ao abrir só se a última foi há mais de 6 h; aberto com o Windows (escondido), espera 3 min para
  // não competir com a inicialização do PC. O botão "Sincronizar" continua valendo a qualquer hora.
  if (algumaConta() && Date.now() - ultimaSincContas() >= 6 * 3600_000) {
    if (escondido) setTimeout(() => void sincronizarComAviso(), 3 * 60_000).unref()
    else void sincronizarComAviso()
  }
  // Instalações e desinstalações feitas pelas lojas aparecem sozinhas. Com a janela aberta detecta a cada 2 min;
  // escondido na bandeja ninguém está olhando, então só a cada 10 min (o suficiente para o vigia achar jogos novos).
  // Na bandeja só os detectores baratos (Steam/Epic por arquivo) rodam todo ciclo; Xbox (Get-AppxPackage) e os de registro
  // só 1x/h. Com a janela aberta os caros rodam a cada 10 min. Abrir a janela/focar faz a detecção completa.
  const ciclo = (): void => {
    const aberta = !!janelaPrincipal()
    void atualizarTudo({ leve: true, intervaloCarosMs: aberta ? 600_000 : 3600_000 })
    setTimeout(ciclo, aberta ? 120_000 : 600_000).unref()
  }
  setTimeout(ciclo, 120_000).unref()
})

app.on('before-quit', () => {
  // Nenhum erro aqui pode impedir o app de fechar nem de salvar o banco.
  try { pararGravador() } catch { /* segue */ }
  try { pararVigia() } catch { /* segue */ }
  try { salvarJa() } catch { /* salvarJa já registra a falha */ }
})

app.on('window-all-closed', () => {
  // Com a bandeja ligada, fechar a janela (destruída) não encerra o app.
  if (!AUTOTESTE && !GERAR_ICONE && !MEDIR && !CONECTAR_STEAM && !fecharVaiParaBandeja()) app.quit()
})
