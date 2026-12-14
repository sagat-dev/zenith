// Canais IPC da gravação (Fase 5). O index.ts chama registrarIpcObs(). Os canais obs:* passam pela fachada
// (gravacao.ts), que escolhe o motor: gravador do Zenith (padrão) ou OBS.
import { ipcMain, shell } from 'electron'
import { mkdir } from 'fs/promises'
import { relative, resolve, isAbsolute } from 'path'
import { definirAjuste } from './banco'
import { avisarTodos } from './ipc'
import { estadoGravacao, gravar, gravacoesDoJogo, parar, print, salvarReplay } from './gravacao'
import { nomeDoJogo, pastaDoJogo, pastaGravacoes } from './gravador/arquivos'
import { baixarGravador, reavaliar } from './gravador/motor'
import { prepararObs } from './obs'

function dentroDaPasta(arquivo: string): boolean {
  const rel = relative(resolve(pastaGravacoes()), resolve(arquivo))
  return !!rel && !rel.startsWith('..') && !isAbsolute(rel)
}

const AJUSTES_PERMITIDOS: Record<string, (v: string) => boolean> = {
  'gravacao:motor': (v) => v === 'zenith' || v === 'obs',
  'gravacao:replay_s': (v) => [15, 30, 60, 120].includes(Number(v)),
  'gravacao:replay_auto': (v) => v === '0' || v === '1',
  'gravacao:fps': (v) => v === '30' || v === '60'
}

export function registrarIpcObs(): void {
  ipcMain.handle('obs:estado', () => estadoGravacao())
  ipcMain.handle('obs:preparar', () => prepararObs())
  ipcMain.handle('obs:gravar', () => gravar())
  ipcMain.handle('obs:parar', () => parar())
  ipcMain.handle('obs:replay', () => salvarReplay())
  ipcMain.handle('obs:print', () => print())
  ipcMain.handle('obs:gravacoes', (_e, jogoId: string) => gravacoesDoJogo(String(jogoId)))
  ipcMain.handle('obs:abrir', async (_e, arquivo: string) => {
    if (typeof arquivo === 'string' && dentroDaPasta(arquivo)) await shell.openPath(arquivo)
  })
  ipcMain.handle('obs:abrirPasta', async (_e, jogoId?: string) => {
    const nome = jogoId ? nomeDoJogo(String(jogoId)) : undefined
    const pasta = nome ? pastaDoJogo(nome) : pastaGravacoes()
    await mkdir(pasta, { recursive: true })
    await shell.openPath(pasta)
  })
  ipcMain.handle('obs:definirAjuste', async (_e, chave: string, valor: string) => {
    const ok = AJUSTES_PERMITIDOS[String(chave)]?.(String(valor))
    if (!ok) return { ok: false, erro: 'Ajuste inválido.' }
    if (String(chave) === 'gravacao:motor') {
      // trocar de motor no meio de uma gravação deixaria o arquivo órfão no motor antigo
      const atual = await estadoGravacao()
      if (atual.gravando) return { ok: false, erro: 'Pare a gravação em andamento antes de trocar o gravador.' }
    }
    definirAjuste(String(chave), String(valor))
    await reavaliar()
    const estado = await estadoGravacao()
    avisarTodos('obs:mudou', estado)
    return { ok: true }
  })
  ipcMain.handle('obs:baixarGravador', () => baixarGravador())
}
