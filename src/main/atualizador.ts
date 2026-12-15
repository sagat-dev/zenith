// Atualização automática pelas releases do GitHub (electron-updater, provider github no electron-builder.yml).
// Repo público: não precisa de token. Só funciona no app INSTALADO (Setup NSIS); o portátil e o modo dev ficam fora.
// Fluxo: confere 40 s depois de abrir e a cada 6 h → baixa sozinho em segundo plano → avisa (notificação do Windows +
// cartão em Contas) → instala ao clicar "Reiniciar e atualizar" ou na próxima vez que o Zenith for fechado de vez.
import { app, BrowserWindow, ipcMain, Notification } from 'electron'
import { autoUpdater } from 'electron-updater'
import { registrar } from './log'
import { itensDasNotas } from '../compartilhado/notasAtualizacao'
import type { EstadoAtualizacao } from '../compartilhado/tipos'

const SEIS_HORAS = 6 * 60 * 60 * 1000
let estado: EstadoAtualizacao = { fase: 'desligado', atual: app.getVersion() }
let avisou = false

function mudar(parcial: Partial<EstadoAtualizacao>): void {
  estado = { ...estado, ...parcial }
  for (const w of BrowserWindow.getAllWindows()) if (!w.isDestroyed()) w.webContents.send('atualizacao:mudou', estado)
}

function motivoDesligado(): string | null {
  if (!app.isPackaged) return 'Só funciona no Zenith instalado (este é o modo de desenvolvimento).'
  if (process.env.PORTABLE_EXECUTABLE_FILE) return 'A versão portátil não se atualiza sozinha: baixe a nova no GitHub ou use o instalador.'
  return null
}

async function verificar(manual = false): Promise<void> {
  if (estado.fase === 'desligado' || estado.fase === 'baixando' || estado.fase === 'pronta') return
  mudar({ fase: 'verificando', erro: undefined })
  try {
    await autoUpdater.checkForUpdates()
  } catch (e) {
    registrar('atualização: falhou ao verificar', e as Error)
    // Sem internet na checagem automática não é erro para mostrar: volta ao estado de "em dia" e tenta de novo depois.
    mudar(manual ? { fase: 'erro', erro: 'Não deu para falar com o GitHub. Confira a internet e tente de novo.' } : { fase: 'atual' })
  }
}

function instalarAgora(): void {
  if (estado.fase !== 'pronta') return
  registrar(`atualização: reiniciando para instalar ${estado.nova}`)
  // isSilent = true (sem telas do instalador), isForceRunAfter = true (abre o Zenith de novo no fim).
  setImmediate(() => autoUpdater.quitAndInstall(true, true))
}

/** `ativo = false` nos modos de teste (autoteste, medir memória...): registra o IPC mas nunca fala com o GitHub. */
export function iniciarAtualizador(ativo: boolean): void {
  ipcMain.handle('atualizacao:estado', () => estado)
  ipcMain.handle('atualizacao:verificar', async () => {
    await verificar(true)
    return estado
  })
  ipcMain.handle('atualizacao:instalar', () => instalarAgora())

  const motivo = ativo ? motivoDesligado() : 'Desligado nos modos de teste.'
  if (motivo) {
    estado = { ...estado, fase: 'desligado', motivo }
    return
  }
  estado = { ...estado, fase: 'atual' }

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true
  autoUpdater.disableWebInstaller = true
  autoUpdater.allowPrerelease = false
  autoUpdater.logger = { info: () => undefined, warn: (m: unknown) => registrar('atualização (aviso):', String(m)), error: (m: unknown) => registrar('atualização (erro):', String(m)), debug: () => undefined }

  autoUpdater.on('update-not-available', (info) => {
    registrar(`atualização: em dia (instalada ${app.getVersion()}, GitHub ${info.version})`)
    mudar({ fase: 'atual', verificadoEm: Date.now() })
  })
  autoUpdater.on('update-available', (info) => {
    registrar(`atualização: ${info.version} disponível, baixando`)
    mudar({ fase: 'baixando', nova: info.version, progresso: 0, verificadoEm: Date.now(), notas: itensDasNotas(info.releaseNotes) })
  })
  autoUpdater.on('download-progress', (p) => mudar({ fase: 'baixando', progresso: Math.round(p.percent) }))
  autoUpdater.on('update-downloaded', (info) => {
    registrar(`atualização: ${info.version} baixada`)
    mudar({ fase: 'pronta', nova: info.version, progresso: 100 })
    if (!avisou && Notification.isSupported()) {
      avisou = true
      const n = new Notification({ title: `Zenith ${info.version} está pronto`, body: 'Clique para reiniciar e atualizar agora. Se preferir, ele instala sozinho na próxima vez que você sair do Zenith.' })
      n.on('click', instalarAgora)
      n.show()
    }
  })
  autoUpdater.on('error', (e) => {
    registrar('atualização: erro', e)
    if (estado.fase === 'baixando') mudar({ fase: 'erro', erro: 'O download da atualização falhou. Ele tenta de novo mais tarde.' })
  })

  setTimeout(() => void verificar(), 40_000)
  setInterval(() => {
    if (estado.fase === 'erro') estado = { ...estado, fase: 'atual' }
    void verificar()
  }, SEIS_HORAS)
}
