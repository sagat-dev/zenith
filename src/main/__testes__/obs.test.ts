import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync, utimesSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

const salvos: unknown[] = []
vi.mock('electron', () => ({ app: { getPath: () => process.env.ZTESTE_VIDEOS ?? '' }, BrowserWindow: { getAllWindows: () => [] } }))
vi.mock('../ipc', () => ({ avisarTodos: (c: string, d: unknown) => c === 'obs:salvou' && salvos.push(d) }))
vi.mock('../vigia', () => ({ sessoesAtivas: () => [{ jogoId: 'j1', nome: 'Jogo: Teste?', inicio: 1 }] }))
vi.mock('../banco', () => ({ consultar: () => [{ nome: 'Jogo: Teste?' }], ajuste: () => null }))
vi.mock('obs-websocket-js', () => ({ OBSWebSocket: class {} }))

import { __testes, gravacoesDaPasta, gravacoesDoJogo, moverArquivo, nomeArquivo, parar, print, prepararObs, salvarReplay, sanitizar, tipoDoArquivo } from '../obs'

let dir: string
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'zobs-'))
  process.env.ZTESTE_VIDEOS = join(dir, 'Videos')
  salvos.length = 0
  __testes.zerar()
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('prepararObs com config ilegível', () => {
  it('não sobrescreve um config.json inválido', async () => {
    const d = mkdtempSync(join(tmpdir(), 'zobs-'))
    const c = join(d, 'config.json')
    writeFileSync(c, '{ isto não é json')
    const r = await prepararObs({ caminhoConfig: c, aberto: async () => false })
    expect(r.ok).toBe(false)
    expect(r.erro).toMatch(/ilegível/)
    expect(readFileSync(c, 'utf8')).toBe('{ isto não é json')
    rmSync(d, { recursive: true, force: true })
  })
})

describe('prepararObs', () => {
  const cfg = () => join(dir, 'obs', 'config.json')
  it('liga, gera senha quando falta e preserva campos', async () => {
    mkdirSync(join(dir, 'obs'))
    writeFileSync(cfg(), JSON.stringify({ alerts_enabled: false, server_enabled: false, server_port: 4466 }))
    const r = await prepararObs({ caminhoConfig: cfg(), aberto: async () => false })
    expect(r.ok).toBe(true)
    const c = JSON.parse(readFileSync(cfg(), 'utf8'))
    expect(c.server_enabled).toBe(true)
    expect(c.server_port).toBe(4466)
    expect(c.alerts_enabled).toBe(false)
    expect(c.auth_required).toBe(true)
    expect(c.server_password).toHaveLength(20)
  })
  it('mantém a senha existente', async () => {
    mkdirSync(join(dir, 'obs'))
    writeFileSync(cfg(), JSON.stringify({ server_enabled: false, server_password: 'abc' }))
    await prepararObs({ caminhoConfig: cfg(), aberto: async () => false })
    expect(JSON.parse(readFileSync(cfg(), 'utf8')).server_password).toBe('abc')
  })
  it('recusa com o OBS aberto e não escreve', async () => {
    const r = await prepararObs({ caminhoConfig: cfg(), aberto: async () => true })
    expect(r.ok).toBe(false)
    expect(r.erro).toMatch(/Feche o OBS/)
    expect(existsSync(cfg())).toBe(false)
  })
})

describe('nomes', () => {
  it('sanitiza', () => {
    expect(sanitizar('Jogo: Teste?')).toBe('Jogo Teste')
    expect(sanitizar('Fim...  ')).toBe('Fim')
    expect(sanitizar('CON')).toBe('_CON')
    expect(sanitizar('???')).toBe('Sem nome')
    expect(sanitizar('a'.repeat(200)).length).toBe(80)
  })
  it('nome do arquivo e tipo', () => {
    const d = new Date(2026, 11, 14, 9, 5, 7)
    expect(nomeArquivo('Jogo: X', 'video', d, 'mp4')).toBe('Jogo X 2026-12-14 09-05-07.mp4')
    expect(nomeArquivo('Jogo', 'replay', d, '.mp4')).toBe('Jogo Replay 2026-12-14 09-05-07.mp4')
    expect(nomeArquivo('Jogo', 'print', d, '.png')).toBe('Jogo Print 2026-12-14 09-05-07.png')
    expect(tipoDoArquivo('Jogo Replay 2026-12-14 09-05-07.mp4')).toBe('replay')
    expect(tipoDoArquivo('Jogo Print 2026-12-14 09-05-07.png')).toBe('print')
    expect(tipoDoArquivo('Jogo 2026-12-14 09-05-07.mp4')).toBe('video')
  })
})

describe('arquivos', () => {
  it('moverArquivo cria a pasta e move', async () => {
    const o = join(dir, 'a.mp4')
    writeFileSync(o, 'x')
    const d = join(dir, 'sub', 'b.mp4')
    await moverArquivo(o, d)
    expect(existsSync(o)).toBe(false)
    expect(readFileSync(d, 'utf8')).toBe('x')
  })
  it('moverArquivo desiste com origem inexistente', async () => {
    await expect(moverArquivo(join(dir, 'nao.mp4'), join(dir, 'x.mp4'), 2, 1)).rejects.toBeTruthy()
  })
  it('lista por data desc, só mídia', () => {
    const p = join(dir, 'pasta')
    mkdirSync(p)
    writeFileSync(join(p, 'a.mp4'), '1')
    writeFileSync(join(p, 'b Print 2026-01-01 00-00-00.png'), '22')
    writeFileSync(join(p, 'c.txt'), '3')
    utimesSync(join(p, 'a.mp4'), 1000, 1000)
    utimesSync(join(p, 'b Print 2026-01-01 00-00-00.png'), 2000, 2000)
    const l = gravacoesDaPasta(p)
    expect(l.map((g) => g.tipo)).toEqual(['print', 'video'])
    expect(l[0].bytes).toBe(2)
  })
  it('gravacoesDoJogo usa a pasta do nome do jogo', () => {
    const p = join(dir, 'Videos', 'Zenith', 'Jogo Teste')
    mkdirSync(p, { recursive: true })
    writeFileSync(join(p, 'v.mp4'), '1')
    expect(gravacoesDoJogo('j1')).toHaveLength(1)
  })
})

describe('ações com OBS simulado', () => {
  function falso(respostas: Record<string, unknown>) {
    const chamadas: string[] = []
    return {
      chamadas,
      call: async (req: string, dados?: Record<string, unknown>) => {
        chamadas.push(req)
        const r = respostas[req]
        if (typeof r === 'function') return (r as (d?: unknown) => unknown)(dados)
        return r ?? {}
      }
    }
  }
  it('parar move o vídeo para a pasta do jogo e avisa', async () => {
    const orig = join(dir, 'Videos', 'Zenith', '_obs', 'raw.mp4')
    mkdirSync(join(dir, 'Videos', 'Zenith', '_obs'), { recursive: true })
    writeFileSync(orig, 'v')
    __testes.injetar(falso({ StopRecord: { outputPath: orig } }), { gravando: true })
    const r = await parar()
    expect(r.ok).toBe(true)
    expect(r.arquivo).toMatch(/Zenith[\\/]Jogo Teste[\\/]Jogo Teste \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}\.mp4$/)
    expect(existsSync(orig)).toBe(false)
    expect(salvos).toHaveLength(1)
  })
  it('print salva direto na pasta do jogo', async () => {
    const f = falso({
      GetCurrentProgramScene: { currentProgramSceneName: 'Cena' },
      SaveSourceScreenshot: (d: any) => writeFileSync(d.imageFilePath, 'png')
    })
    __testes.injetar(f)
    const r = await print()
    expect(r.ok).toBe(true)
    expect(readFileSync(r.arquivo!, 'utf8')).toBe('png')
    expect(r.arquivo).toMatch(/Jogo Teste Print/)
  })
  it('replay desligado: liga e avisa sem salvar', async () => {
    const f = falso({})
    __testes.injetar(f, { replay: false })
    const r = await salvarReplay()
    expect(r.ok).toBe(false)
    expect(r.erro).toMatch(/replay começou agora/)
    expect(f.chamadas).toEqual(['StartReplayBuffer'])
  })
  it('replay ativo: salva pelo GetLastReplayBufferReplay', async () => {
    const orig = join(dir, 'r.mp4')
    writeFileSync(orig, 'r')
    __testes.injetar(falso({ GetLastReplayBufferReplay: { savedReplayPath: orig } }), { replay: true })
    const r = await salvarReplay()
    expect(r.ok).toBe(true)
    expect(r.arquivo).toMatch(/Jogo Teste Replay/)
  }, 10000)
})
