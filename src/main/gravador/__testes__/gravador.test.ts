import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { spawn, execFileSync } from 'child_process'

vi.mock('electron', () => ({ app: { getPath: () => process.env.ZTESTE_DADOS ?? '' } }))

import { acharFfmpeg, construirArgs, encodersListados } from '../ffmpeg'
import { apagarSegmentos, concatenar, juntarPorBytes, lerLista, lerListaDoDisco, marcaDeLimpeza, pastasOrfas, segmentosDaGravacao, segmentosDoReplay, segmentosParaApagar, textoConcat } from '../segmentos'
import { readFileSync } from 'fs'

let dir: string
beforeEach(() => { dir = mkdtempSync(join(tmpdir(), 'zgrav-')) })
afterEach(() => rmSync(dir, { recursive: true, force: true }))

describe('argumentos do ffmpeg', () => {
  const base = { pastaSegmentos: 'C:\\t\\cap', comAudio: true }
  it('amf com ddagrab, áudio por pipe e segmentos', () => {
    const a = construirArgs({ ...base, encoder: 'h264_amf', monitor: 1 })
    expect(a.join(' ')).toContain('ddagrab=output_idx=1:framerate=60:draw_mouse=0')
    expect(a).toEqual(expect.arrayContaining(['-c:v', 'h264_amf', '-rc', 'cqp', '-qp_i', '21', '-qp_p', '23']))
    expect(a.join(' ')).toContain('-f f32le -ar 48000 -ac 2 -i pipe:3')
    expect(a.join(' ')).toContain('-f segment -segment_time 2 -segment_format mpegts -reset_timestamps 0')
    expect(a).toContain(join('C:\\t\\cap', 'lista.csv'))
    expect(a[a.length - 1]).toBe(join('C:\\t\\cap', 'seg_%06d.ts'))
    expect(a).toContain('1:a')
  })
  it('sem áudio não tem pipe', () => {
    const a = construirArgs({ ...base, comAudio: false, encoder: 'h264_nvenc' })
    expect(a).not.toContain('pipe:3')
    expect(a).not.toContain('1:a')
    expect(a).toContain('h264_nvenc')
  })
  it('qsv usa hwmap e x264 baixa os quadros', () => {
    expect(construirArgs({ ...base, encoder: 'h264_qsv' }).join(' ')).toContain('hwmap=derive_device=qsv,format=qsv')
    expect(construirArgs({ ...base, encoder: 'libx264' }).join(' ')).toContain('hwdownload,format=bgra')
  })
  it('fonte de teste dispensa o ddagrab', () => {
    const a = construirArgs({ ...base, encoder: 'libx264', fonteVideo: ['-f', 'lavfi', '-i', 'testsrc=size=64x64:rate=10'] })
    expect(a.join(' ')).not.toContain('ddagrab')
    expect(a.join(' ')).not.toContain('hwdownload')
  })
  it('lista encoders na ordem de preferência', () => {
    const t = ' V....D libx264  x\n V....D h264_nvenc  y\n V....D h264_amf z\n V....D hevc_amf w'
    expect(encodersListados(t)).toEqual(['h264_amf', 'h264_nvenc', 'libx264'])
  })
})

describe('segmentos', () => {
  const csv = (n: number) => Array.from({ length: n }, (_, i) => `seg_${String(i).padStart(6, '0')}.ts,${i * 2}.000000,${i * 2 + 2}.000000`).join('\n') + '\n'
  it('lê a lista csv', () => {
    const l = lerLista(csv(3), 'P')
    expect(l.map((s) => s.idx)).toEqual([0, 1, 2])
    expect(l[2]).toMatchObject({ ini: 4, fim: 6 })
  })
  it('apaga só o que passa de replay+6 s', () => {
    const l = lerLista(csv(30), 'P') // 60 s
    const ap = segmentosParaApagar(l, 30, null)
    expect(ap.every((s) => s.fim < 60 - 36)).toBe(true)
    expect(ap.length).toBe(11) // fim 2..22
    // gravando desde o 5: preserva do 5 em diante
    expect(segmentosParaApagar(l, 30, 5).map((s) => s.idx)).toEqual([0, 1, 2, 3, 4])
  })
  it('replay pega os últimos N s e gravação da marca até o fim', () => {
    const l = lerLista(csv(30), 'P')
    expect(segmentosDoReplay(l, 10).map((s) => s.idx)).toEqual([25, 26, 27, 28, 29])
    expect(segmentosDoReplay(lerLista(csv(2), 'P'), 30)).toHaveLength(2)
    expect(segmentosDaGravacao(l, 27).map((s) => s.idx)).toEqual([27, 28, 29])
  })
  it('apaga arquivos de verdade e escapa o concat', async () => {
    mkdirSync(join(dir, 'c'))
    for (let i = 0; i < 10; i++) writeFileSync(join(dir, 'c', `seg_${String(i).padStart(6, '0')}.ts`), 'x')
    writeFileSync(join(dir, 'c', 'lista.csv'), csv(10))
    const l = lerListaDoDisco(join(dir, 'c'))
    await apagarSegmentos(segmentosParaApagar(l, 1, null))
    expect(existsSync(join(dir, 'c', 'seg_000000.ts'))).toBe(false)
    expect(existsSync(join(dir, 'c', 'seg_000009.ts'))).toBe(true)
    expect(textoConcat(["C:\\a\\it's.ts"])).toBe("file 'C:/a/it'\\''s.ts'\n")
  })
})

describe('gravação sendo salva (salvando) e concatenação por stream', () => {
  const csv = (n: number) => Array.from({ length: n }, (_, i) => `seg_${String(i).padStart(6, '0')}.ts,${i * 2}.000000,${i * 2 + 2}.000000`).join('\n') + '\n'
  it('a limpeza respeita a marca enquanto grava OU salva', () => {
    expect(marcaDeLimpeza(true, false, 7)).toBe(7)
    expect(marcaDeLimpeza(false, true, 7)).toBe(7) // parar() esperando o segmento fechar: era aqui que o começo sumia
    expect(marcaDeLimpeza(false, false, 7)).toBeNull()
    const l = lerLista(csv(60), 'P') // 120 s de captura, gravação começou no segmento 0
    // sem o flag (bug antigo), 3 s depois de parar() a limpeza apagava quase tudo; com ele, nada
    expect(segmentosParaApagar(l, 30, marcaDeLimpeza(false, false, 0)).length).toBeGreaterThan(40)
    expect(segmentosParaApagar(l, 30, marcaDeLimpeza(false, true, 0))).toHaveLength(0)
  })
  it('junta milhares de arquivos por bytes, na ordem, sem limite de linha de comando', async () => {
    mkdirSync(join(dir, 'm'))
    const nomes: string[] = []
    for (let i = 0; i < 3000; i++) {
      const n = join(dir, 'm', `seg_${String(i).padStart(6, '0')}.ts`)
      writeFileSync(n, Buffer.from([i & 255, (i >> 8) & 255, 7]))
      nomes.push(n)
    }
    expect(nomes.join('|').length).toBeGreaterThan(32000) // passaria do limite do CreateProcess com concat:
    const saida = join(dir, 'tudo.ts')
    await juntarPorBytes(nomes, saida)
    const b = readFileSync(saida)
    expect(b.length).toBe(9000)
    expect([...b.subarray(0, 6)]).toEqual([0, 0, 7, 1, 0, 7])
    expect([...b.subarray(8997)]).toEqual([2999 & 255, 2999 >> 8, 7])
  })
  it('pastas órfãs: apaga as velhas, poupa as em uso e as falhou_ recentes', () => {
    const dia = 86_400_000
    const agora = 100 * dia
    const e = [
      { nome: '1700', mtimeMs: agora - 5 * dia }, { nome: '1701', mtimeMs: agora }, { nome: 'falhou_1', mtimeMs: agora - 2 * dia },
      { nome: 'falhou_2', mtimeMs: agora - 9 * dia }, { nome: 'saida_1.mp4', mtimeMs: agora }
    ]
    expect(pastasOrfas(e, agora, ['1701'])).toEqual(['1700', 'falhou_2', 'saida_1.mp4'])
  })
})

const ff = (() => { try { return acharFfmpeg() } catch { return null } })()
describe.skipIf(!ff)('integração com o ffmpeg real (fontes sintéticas)', () => {
  it('grava ~5 s em segmentos e concatena 3 s com vídeo e áudio', async () => {
    const pasta = join(dir, 'cap')
    mkdirSync(pasta)
    const args = construirArgs({
      encoder: 'libx264', pastaSegmentos: pasta, comAudio: true, segundosPorSegmento: 1,
      fonteVideo: ['-re', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=30'] // -re: testsrc não é em tempo real sozinho
    }).map((a) => (a === '120' ? '30' : a)) // GOP de 1 s para segmentos de 1 s
    const p = spawn(ff!, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe', 'pipe'] })
    let log = ''
    p.stderr!.on('data', (d) => (log += d))
    const saidaPipe = p.stdio[3] as NodeJS.WritableStream
    saidaPipe.on('error', () => undefined)
    const t0 = Date.now()
    let fase = 0
    const bloco = 4800
    while (Date.now() - t0 < 5500) {
      const b = Buffer.alloc(bloco * 2 * 4)
      for (let i = 0; i < bloco; i++) {
        const v = Math.sin((2 * Math.PI * 440 * (fase + i)) / 48000) * 0.3
        b.writeFloatLE(v, i * 8)
        b.writeFloatLE(v, i * 8 + 4)
      }
      fase += bloco
      saidaPipe.write(b)
      await new Promise((r) => setTimeout(r, 100))
    }
    p.stdin!.write('q')
    saidaPipe.end()
    // com o pipe de áudio o 'q' não encerra o ffmpeg: mata depois de 1,5 s (os segmentos fechados bastam)
    await new Promise<void>((r) => { const t = setTimeout(() => { p.kill(); r() }, 1500); p.once('exit', () => { clearTimeout(t); r() }) })
    const lista = lerListaDoDisco(pasta)
    expect(lista.length, log).toBeGreaterThanOrEqual(3)
    const sel = segmentosDoReplay(lista, 3)
    const saida = join(dir, 'replay.mp4')
    const r = await concatenar(ff!, sel, saida)
    expect(r.ok, r.erro).toBe(true)
    const probe = join(ff!, '..', 'ffprobe.exe')
    if (existsSync(probe)) {
      const out = execFileSync(probe, ['-v', 'error', '-show_entries', 'stream=codec_type,codec_name,duration', '-of', 'csv=p=0', saida], { encoding: 'utf8' })
      expect(out).toMatch(/video/)
      expect(out).toMatch(/audio/)
    } else {
      const info = execFileSync(ff!, ['-hide_banner', '-i', saida], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).toString()
      expect(info).toBeDefined()
    }
  }, 40000)
})
