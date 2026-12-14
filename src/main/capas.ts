// Capas escolhidas por ele: arquivos em %APPDATA%\Zenith\capas (servidos por zarte://arquivo/<nome>).
import { app } from 'electron'
import { unlink } from 'fs/promises'
import { basename, join } from 'path'

export const pastaCapas = (): string => join(app.getPath('userData'), 'capas')

/** Apaga o arquivo de uma capa própria (valor `zarte://arquivo/<nome>`); ignora qualquer outro valor. */
export async function apagarArquivoCapa(valor: string | null | undefined): Promise<void> {
  const m = /^zarte:\/\/arquivo\/([\w.-]+)$/.exec(valor ?? '')
  if (!m || /^\.+$/.test(m[1])) return
  try {
    await unlink(join(pastaCapas(), basename(m[1])))
  } catch {
    /* já não existe */
  }
}
