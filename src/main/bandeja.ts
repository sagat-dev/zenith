import { app, BrowserWindow, Menu, Tray, ipcMain, nativeImage } from 'electron'
import { execFile } from 'child_process'
import { ajuste, definirAjuste } from './banco'
import { registrar } from './log'
import { extrairValorReg, precisaRegravar } from './inicioLogica'

// Bandeja (Fase 6): fechar a janela esconde o Zenith em vez de encerrar, para o tempo de jogo
// continuar contando. "Sair" no menu da bandeja encerra de verdade.

let bandeja: Tray | null = null
let saindo = false

export const minimizarAoJogar = () => ajuste('app:minimizar_ao_jogar') !== '0'

/** Um jogo abriu: o Zenith sai da frente e vai para a bandeja (some da barra de tarefas e libera a RAM da janela). */
export function minimizarPorJogo(win: BrowserWindow | null | undefined): void {
  if (!win || win.isDestroyed() || !minimizarAoJogar()) return
  irParaBandeja(win)
}

export const fecharVaiParaBandeja = () => ajuste('bandeja:fechar') !== '0'

function argsInicio() {
  // Em desenvolvimento o exe é o electron.exe e precisa da pasta do app; empacotado, só a flag.
  return app.isPackaged ? ['--escondido'] : [app.getAppPath(), '--escondido']
}

const CHAVE_RUN = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run'

/** Valor `Zenith` da chave Run do usuário (null = não existe). `getLoginItemSettings` não aceita `name`, por isso lemos direto. */
export function lerValorInicio(): Promise<string | null> {
  return new Promise((resolve) => {
    execFile('reg', ['query', CHAVE_RUN, '/v', 'Zenith'], { timeout: 10_000, windowsHide: true }, (err, saida) => {
      if (err) return resolve(null)
      resolve(extrairValorReg(String(saida)))
    })
  })
}

/** Instalado em outra pasta / atualizado: o valor da chave Run aponta para um exe antigo. Corrige sem criar o valor se ele não existe. */
export async function corrigirInicioComWindows(): Promise<void> {
  if (!app.isPackaged) return
  try {
    const atual = await lerValorInicio()
    if (!precisaRegravar(atual, process.execPath, !!process.env['PORTABLE_EXECUTABLE_FILE'])) return
    app.setLoginItemSettings({ openAtLogin: true, name: 'Zenith', path: process.execPath, args: ['--escondido'] })
    registrar(`abrir com o Windows: caminho corrigido (${atual} -> ${process.execPath})`)
  } catch (e) {
    registrar(`abrir com o Windows: falha ao corrigir (${e instanceof Error ? e.message : String(e)})`)
  }
}

export async function abreComWindows(): Promise<boolean> {
  return (await lerValorInicio()) !== null
}

export function definirAbreComWindows(ligar: boolean): void {
  app.setLoginItemSettings({ openAtLogin: ligar, path: process.execPath, args: argsInicio(), name: 'Zenith' })
  registrar(`abrir com o Windows: ${ligar ? 'ligado' : 'desligado'}`)
}

export function mostrar(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore()
  win.show()
  win.focus()
}

/** Libera memória depois que a janela some (coletor do V8, se o app expôs `gc`). Não esvazia o cache do Chromium: as capas voltariam da rede/disco toda vez. */
export function limparMemoria(): void {
  setTimeout(() => {
    ;(globalThis as { gc?: () => void }).gc?.()
  }, 1500).unref()
}

/**
 * "Esconder na bandeja" = DESTRUIR a janela principal (libera o processo do renderer, ~100-200 MB).
 * Abrir de novo pela bandeja recria a janela (`abrir`). É o que o botão fechar usa.
 */
export function irParaBandeja(win: BrowserWindow): void {
  if (!win.isDestroyed()) win.destroy()
  limparMemoria()
}

/** Liga o "fechar" da janela: vai para a bandeja (destrói) ou, com a opção desligada, encerra o app. */
export function ligarFechar(win: BrowserWindow): void {
  win.on('close', (e) => {
    if (saindo) return
    if (!fecharVaiParaBandeja()) {
      app.quit()
      return
    }
    e.preventDefault()
    setImmediate(() => irParaBandeja(win)) // destruir fora do evento 'close'
  })
}

/** `abrir` cria/mostra a janela principal (que pode não existir); vem de index.ts para não haver import circular. */
export function criarBandeja(abrir: () => void, icone: string): void {
  const img = nativeImage.createFromPath(icone.replace(/icon\.ico$/, 'icon.png')).resize({ width: 16, height: 16 })
  bandeja = new Tray(img.isEmpty() ? nativeImage.createFromPath(icone) : img)
  bandeja.setToolTip('Zenith')
  bandeja.setContextMenu(
    Menu.buildFromTemplate([
      { label: 'Abrir o Zenith', click: abrir },
      { type: 'separator' },
      {
        label: 'Sair',
        click: () => {
          saindo = true
          app.quit()
        }
      }
    ])
  )
  bandeja.on('click', abrir)
  app.on('before-quit', () => (saindo = true))
}

export function registrarIpcBandeja(): void {
  const prefs = async () => ({ bandeja: fecharVaiParaBandeja(), abreComWindows: await abreComWindows(), minimizarAoJogar: minimizarAoJogar() })
  ipcMain.handle('app:preferencias', prefs)
  ipcMain.handle('app:definirPreferencia', async (_e, chave: 'bandeja' | 'abreComWindows' | 'minimizarAoJogar', valor: boolean) => {
    if (chave === 'bandeja') definirAjuste('bandeja:fechar', valor ? '1' : '0')
    else if (chave === 'minimizarAoJogar') definirAjuste('app:minimizar_ao_jogar', valor ? '1' : '0')
    else definirAbreComWindows(valor)
    return await prefs()
  })
}
