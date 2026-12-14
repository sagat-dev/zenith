// Janela de login das lojas (Epic, GOG): a página oficial da loja, aberta pelo próprio Zenith.
// O Zenith nunca vê a senha: só lê o código que a loja devolve no fim e troca pelo token.
import { BrowserWindow } from 'electron'
import { registrar, semQuery } from '../log'

interface OpcoesLogin {
  url: string
  titulo: string
  /** sessão separada por loja: os cookies do login não se misturam com o resto do app */
  particao: string
  /** chamada a cada página carregada; devolve o código quando o login terminou */
  extrair: (url: string, win: BrowserWindow) => Promise<string | null>
}

let aberta: BrowserWindow | null = null

/** Abre a janela e resolve com o código (ou null se a pessoa fechou a janela). */
export function abrirLogin(op: OpcoesLogin, pai?: BrowserWindow | null): Promise<string | null> {
  aberta?.close()
  return new Promise((resolver) => {
    const win = new BrowserWindow({
      width: 520,
      height: 760,
      title: op.titulo,
      parent: pai ?? undefined,
      modal: false,
      backgroundColor: '#111318',
      autoHideMenuBar: true,
      webPreferences: { partition: op.particao, contextIsolation: true, nodeIntegration: false, sandbox: true }
    })
    aberta = win
    let terminou = false
    const fim = (codigo: string | null, motivo: string) => {
      if (terminou) return
      terminou = true
      registrar(`login ${op.titulo}: ${motivo}`)
      resolver(codigo)
      // fecha fora do evento de navegação (fechar dentro dele é frágil no Electron)
      setTimeout(() => !win.isDestroyed() && win.destroy(), 0)
    }
    const achou = (url: string, ev?: { preventDefault: () => void }) =>
      op.extrair(url, win).then((c) => {
        if (c) {
          ev?.preventDefault?.()
          fim(c, 'código recebido')
        }
      }).catch(() => {})
    const conferir = async () => {
      if (win.isDestroyed()) return
      try {
        const c = await op.extrair(win.webContents.getURL(), win)
        if (c) fim(c, 'código recebido')
      } catch {
        /* página ainda carregando */
      }
    }
    win.webContents.on('did-finish-load', conferir)
    win.webContents.on('did-navigate', (_e, url) => (registrar(`login ${op.titulo}: página ${semQuery(url)}`), conferir()))
    win.webContents.on('did-navigate-in-page', conferir)
    win.webContents.on('did-redirect-navigation', (_e, url) => achou(url))
    win.webContents.on('will-redirect', (e, url) => achou(url, e))
    win.webContents.on('will-navigate', (e, url) => achou(url, e))
    win.webContents.on('did-fail-load', (_e, cod, desc, url) => cod !== -3 && registrar(`login ${op.titulo}: falhou ${cod} ${desc} ${semQuery(url)}`))
    win.webContents.on('render-process-gone', (_e, d) => registrar(`login ${op.titulo}: página caiu`, d))
    // a própria página pode tentar se fechar (window.close) no fim do login: confere a URL antes
    win.on('close', () => {
      const url = win.webContents.getURL()
      registrar(`login ${op.titulo}: janela fechando em ${semQuery(url)}`)
    })
    // links que abririam outra janela (termos, "esqueci a senha") ficam nesta mesma
    win.webContents.setWindowOpenHandler(({ url }) => {
      win.loadURL(url).catch(() => {})
      return { action: 'deny' }
    })
    win.on('closed', () => {
      if (aberta === win) aberta = null
      fim(null, 'janela fechada sem código')
    })
    win.loadURL(op.url).catch(() => {}) // a GOG redireciona (auth → login.gog.com) e o loadURL acusa ERR_FAILED, mas a página carrega
  })
}

export const textoDaPagina = (win: BrowserWindow): Promise<string> =>
  win.webContents.executeJavaScript('document.body ? document.body.innerText : ""', true)
