// Ponta a ponta do gravador com uma janela PRÓPRIA fora da tela (nunca a tela do usuário). Só roda com ZENITH_E2E=1:
//   ZENITH_E2E=1 npx vitest run src/main/gravador/__testes__/e2e.test.ts
import { describe, expect, it, vi } from 'vitest'
import { execFileSync, spawn } from 'child_process'
import { existsSync, mkdtempSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const dados = mkdtempSync(join(tmpdir(), 'zgrav-e2e-'))
process.env.ZTESTE_DADOS = dados
vi.mock('electron', () => ({
  app: { getPath: () => process.env.ZTESTE_DADOS ?? '', on: () => undefined, quit: () => undefined },
  screen: { getAllDisplays: () => [{ id: 1 }], getDisplayNearestPoint: () => ({ id: 1 }), getCursorScreenPoint: () => ({ x: 0, y: 0 }), screenToDipPoint: (p: unknown) => p },
  desktopCapturer: {}, BrowserWindow: { getAllWindows: () => [] }, ipcMain: {}, session: {}
}))
vi.mock('../../banco', () => ({ ajuste: (c: string) => (c === 'gravacao:replay_auto' ? '0' : null), consultar: () => [] }))
vi.mock('../../ipc', () => ({ avisarTodos: () => undefined }))
vi.mock('../../vigia', () => ({ aoSessoesMudarem: () => undefined, sessoesAtivas: () => [] }))
vi.mock('../../log', () => ({ registrar: (...a: unknown[]) => console.log('[log]', ...a) }))
vi.mock('../../overlay', () => ({ indicadorGravacao: () => undefined }))

import { acharFfmpeg } from '../ffmpeg'
import { __testes, gravar, parar } from '../motor'

const ff = (() => { try { return acharFfmpeg() } catch { return null } })()
const eletron = join(process.cwd(), 'node_modules', 'electron', 'dist', 'electron.exe')

describe.skipIf(process.env.ZENITH_E2E !== '1' || !ff || !existsSync(eletron))('gravador de ponta a ponta (janela própria fora da tela)', () => {
  it('grava ~20 s e o mp4 final tem ~20 s', async () => {
    const janela = spawn(eletron, [join(__dirname, 'janelaAnimada.cjs')], { stdio: ['ignore', 'pipe', 'ignore'] })
    await new Promise<void>((res, rej) => { janela.stdout!.on('data', (d) => String(d).includes('pronta') && res()); setTimeout(() => rej(new Error('janela não abriu')), 20000) })
    await new Promise((r) => setTimeout(r, 1500)) // a janela precisa estar composta para o gfxcapture achá-la
    try {
      __testes.capturarJanela('ZenithJanelaDeTeste')
      const g = await gravar()
      expect(g.ok, g.erro).toBe(true)
      await new Promise((r) => setTimeout(r, 20_000))
      const p = await parar()
      expect(p.ok, p.erro).toBe(true)
      const probe = join(ff!, '..', 'ffprobe.exe')
      const dur = Number(execFileSync(probe, ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', p.arquivo!], { encoding: 'utf8' }).trim())
      console.log('duração do mp4 final:', dur)
      expect(dur).toBeGreaterThan(18)
      expect(dur).toBeLessThan(26)
    } finally {
      janela.kill()
      rmSync(dados, { recursive: true, force: true })
    }
  }, 90_000)
})
