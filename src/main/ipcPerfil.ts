// Canais IPC do perfil. O index.ts chama registrarIpcPerfil(). A janela do cartão é aberta com `carregar` (de index.ts),
// passado por parâmetro para evitar import circular.
import { BrowserWindow, app, clipboard, dialog, ipcMain, shell } from 'electron'
import { copyFile, mkdir, writeFile } from 'fs/promises'
import { extname, join } from 'path'
import { avisarTodos } from './ipc'
import { registrar } from './log'
import { pastaCapas } from './capas'
import { definirImagemPerfil, itensVitrine, lerPerfil, perfilMini, salvarPerfil } from './perfil'

type Carregar = (win: BrowserWindow, pagina: 'index', hash?: string) => Promise<void>

const EXT_OK = new Set(['.png', '.jpg', '.jpeg', '.webp'])
let carregarPagina: Carregar | null = null
let gerando: Promise<string> | null = null

const dois = (n: number): string => String(n).padStart(2, '0')
export function nomeArquivoCartao(d: Date = new Date()): string {
  return `Perfil ${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())} ${dois(d.getHours())}-${dois(d.getMinutes())}-${dois(d.getSeconds())}.png`
}

async function escolherImagem(janela: BrowserWindow | null, tipo: unknown): Promise<boolean> {
  if (tipo !== 'avatar' && tipo !== 'banner') throw new Error('Tipo de imagem inválido.')
  const opcoes = {
    title: tipo === 'avatar' ? 'Escolha a imagem do avatar' : 'Escolha a imagem do banner (de preferência larga, 1600×500)',
    filters: [{ name: 'Imagens', extensions: ['png', 'jpg', 'jpeg', 'webp'] }],
    properties: ['openFile' as const]
  }
  const r = janela ? await dialog.showOpenDialog(janela, opcoes) : await dialog.showOpenDialog(opcoes)
  if (r.canceled || !r.filePaths[0]) return false
  const ext = extname(r.filePaths[0]).toLowerCase()
  if (!EXT_OK.has(ext)) throw new Error('Use uma imagem PNG, JPG ou WebP.')
  const nome = `perfil_${tipo}_${Date.now()}${ext}`
  await mkdir(pastaCapas(), { recursive: true })
  await copyFile(r.filePaths[0], join(pastaCapas(), nome))
  await definirImagemPerfil(tipo, nome)
  return true
}

/** Gera o cartão 1200x630: janela escondida (não usar offscreen, falha neste PC), captura, salva em Imagens\Zenith e copia. */
async function gerarCartao(): Promise<string> {
  if (!carregarPagina) throw new Error('O perfil ainda não está pronto.')
  const win = new BrowserWindow({
    width: 1200,
    height: 630,
    useContentSize: true,
    show: false,
    frame: false,
    resizable: false,
    skipTaskbar: true,
    backgroundColor: '#111318',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false, backgroundThrottling: false }
  })
  try {
    await carregarPagina(win, 'index', 'cartao-perfil')
    // a tela marca <html data-cartao-pronto="1"> quando os dados e as imagens terminaram de carregar
    const limite = Date.now() + 15_000
    for (;;) {
      if (win.isDestroyed()) throw new Error('A janela do cartão foi fechada.')
      const pronto = await win.webContents.executeJavaScript(`document.documentElement.dataset.cartaoPronto === '1'`)
      if (pronto) break
      if (Date.now() > limite) throw new Error('O cartão demorou demais para ficar pronto.')
      await new Promise((r) => setTimeout(r, 120))
    }
    await new Promise((r) => setTimeout(r, 150)) // um respiro para o último quadro pintar
    let img = await win.webContents.capturePage()
    if (img.isEmpty()) throw new Error('A captura do cartão saiu vazia.')
    const t = img.getSize()
    if (t.width !== 1200 || t.height !== 630) img = img.resize({ width: 1200, height: 630, quality: 'best' })
    const pasta = join(app.getPath('pictures'), 'Zenith')
    await mkdir(pasta, { recursive: true })
    const arquivo = join(pasta, nomeArquivoCartao())
    await writeFile(arquivo, img.toPNG())
    clipboard.writeImage(img)
    return arquivo
  } finally {
    if (!win.isDestroyed()) win.destroy()
  }
}

const msg = (e: unknown): string => (e instanceof Error ? e.message : 'Não deu certo.')

export function registrarIpcPerfil(carregar?: Carregar): void {
  if (carregar) carregarPagina = carregar
  ipcMain.handle('perfil:ler', () => lerPerfil())
  ipcMain.handle('perfil:mini', () => perfilMini())
  ipcMain.handle('perfil:salvar', async (_e, parcial: unknown) => {
    try {
      const r = await salvarPerfil(parcial)
      if (r.ok) avisarTodos('perfil:mudou')
      return r
    } catch (e) {
      registrar(`perfil:salvar falhou: ${msg(e)}`)
      return { ok: false, erro: msg(e) }
    }
  })
  ipcMain.handle('perfil:escolherImagem', async (e, tipo: unknown) => {
    try {
      const mudou = await escolherImagem(BrowserWindow.fromWebContents(e.sender), tipo)
      if (mudou) avisarTodos('perfil:mudou')
      return { ok: true, mudou }
    } catch (err) {
      registrar(`perfil:escolherImagem falhou: ${msg(err)}`)
      return { ok: false, mudou: false, erro: msg(err) }
    }
  })
  ipcMain.handle('perfil:buscarItensVitrine', () => itensVitrine())
  ipcMain.handle('perfil:cartao', async () => {
    try {
      gerando ??= gerarCartao().finally(() => (gerando = null))
      return { ok: true, arquivo: await gerando }
    } catch (err) {
      registrar(`perfil:cartao falhou: ${msg(err)}`)
      return { ok: false, erro: msg(err) }
    }
  })
  ipcMain.handle('perfil:abrirPastaCartoes', async () => {
    const pasta = join(app.getPath('pictures'), 'Zenith')
    await mkdir(pasta, { recursive: true })
    await shell.openPath(pasta)
  })
}
