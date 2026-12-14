// Captura do som do PC (loopback WASAPI) por uma janela oculta do Chromium, já que o ffmpeg não faz loopback.
// A página (captura.html) manda PCM float32 intercalado 48 kHz estéreo; aqui ele vira Buffers para o ffmpeg.
import { BrowserWindow, desktopCapturer, ipcMain, session } from 'electron'

export type CarregarCaptura = (win: BrowserWindow, pagina: 'captura') => Promise<void>

export class CapturadorSom {
  private janela: BrowserWindow | null = null
  private ouvindo = false
  private iniciou = false
  private recebeu = false
  /** true quando o som do PC está ligado mas nada chegou ainda (jogo mudo): o motor completa com silêncio. */
  mudo = false
  ultimoErro: string | undefined
  /** chamado quando a captura de som falha DEPOIS de ter iniciado */
  aoFalhar: ((msg: string) => void) | null = null
  constructor(private aoDados: (b: Buffer) => void, private carregar: CarregarCaptura) {}

  private aoPcm = (e: Electron.IpcMainEvent, dados: ArrayBuffer): void => {
    if (e.sender !== this.janela?.webContents) return
    this.recebeu = true
    this.mudo = false
    this.aoDados(Buffer.from(dados))
  }
  private aoErro = (e: Electron.IpcMainEvent, msg: string): void => {
    if (e.sender !== this.janela?.webContents) return
    this.ultimoErro = String(msg)
    if (this.iniciou) this.aoFalhar?.(this.ultimoErro)
  }

  /**
   * Resolve true quando chega o primeiro bloco de som. Se nada chegar no prazo mas também não houver erro
   * (jogo mudo: o loopback não manda nada sem áudio tocando), resolve true com `mudo` = true — o silêncio preenche.
   * Só resolve false em erro de verdade.
   */
  async iniciar(limiteMs = 4000): Promise<boolean> {
    this.parar()
    this.ultimoErro = undefined
    this.iniciou = false
    this.recebeu = false
    this.mudo = false
    const ses = session.fromPartition('zenith-captura')
    ses.setDisplayMediaRequestHandler((_req, cb) => {
      desktopCapturer
        .getSources({ types: ['screen'], thumbnailSize: { width: 1, height: 1 } })
        .then((s) => cb({ video: s[0], audio: 'loopback' }))
        .catch(() => cb({}))
    })
    const win = new BrowserWindow({
      show: false,
      width: 100,
      height: 100,
      skipTaskbar: true,
      webPreferences: { partition: 'zenith-captura', nodeIntegration: true, contextIsolation: false, sandbox: false, backgroundThrottling: false }
    })
    this.janela = win
    win.on('closed', () => { if (this.janela === win) this.janela = null })
    ipcMain.on('captura:pcm', this.aoPcm)
    ipcMain.on('captura:erro', this.aoErro)
    this.ouvindo = true
    const resultado = await new Promise<boolean>((resolve) => {
      let pronto = false
      const fim = (ok: boolean) => {
        if (pronto) return
        pronto = true
        clearTimeout(t)
        clearInterval(v)
        resolve(ok)
      }
      const t = setTimeout(() => { if (!this.recebeu) this.mudo = true; fim(!this.ultimoErro) }, limiteMs)
      const v = setInterval(() => { if (this.ultimoErro) fim(false); else if (this.recebeu) fim(true) }, 50)
      this.carregar(win, 'captura').catch((e: Error) => {
        this.ultimoErro = e.message
        fim(false)
      })
    })
    this.iniciou = resultado
    return resultado
  }

  parar(): void {
    if (this.ouvindo) {
      ipcMain.removeListener('captura:pcm', this.aoPcm)
      ipcMain.removeListener('captura:erro', this.aoErro)
      this.ouvindo = false
    }
    this.iniciou = false
    const j = this.janela
    this.janela = null
    if (j && !j.isDestroyed()) j.destroy()
  }
}
