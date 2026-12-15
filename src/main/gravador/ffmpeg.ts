// ffmpeg do gravador do Zenith: achar/baixar o executável, escolher o encoder e montar os argumentos.
import { app } from 'electron'
import { execFile, execFileSync, spawn } from 'child_process'
import { createHash } from 'crypto'
import { createReadStream, createWriteStream, existsSync, readdirSync } from 'fs'
import { mkdir, rename, rm } from 'fs/promises'
import { join } from 'path'
import { Readable } from 'stream'
import { pipeline } from 'stream/promises'

export type Encoder = 'h264_amf' | 'h264_nvenc' | 'h264_qsv' | 'libx264'
export const ORDEM_ENCODERS: Encoder[] = ['h264_amf', 'h264_nvenc', 'h264_qsv', 'libx264']
/** Tempo máximo do download inteiro (~80 MB). */
export const LIMITE_DOWNLOAD_MS = 10 * 60_000
export const URL_FFMPEG = 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip'
export const URL_FFMPEG_SHA256 = URL_FFMPEG + '.sha256'

export const pastaFfmpeg = (): string => join(app.getPath('userData'), 'ffmpeg')

// ---------- localizar ----------
let cacheFfmpeg: string | null | undefined

export function acharFfmpeg(recarregar = false): string | null {
  if (!recarregar && cacheFfmpeg !== undefined && (cacheFfmpeg === null || existsSync(cacheFfmpeg))) return cacheFfmpeg
  cacheFfmpeg = procurar()
  return cacheFfmpeg
}

function procurar(): string | null {
  const proprio = join(pastaFfmpeg(), 'bin', 'ffmpeg.exe')
  if (existsSync(proprio)) return proprio
  // WinGet: Packages\Gyan.FFmpeg_*\ffmpeg-*\bin\ffmpeg.exe
  const pacotes = join(process.env.LOCALAPPDATA ?? '', 'Microsoft', 'WinGet', 'Packages')
  try {
    for (const p of readdirSync(pacotes).filter((n) => /^Gyan\.FFmpeg/i.test(n))) {
      for (const v of readdirSync(join(pacotes, p)).filter((n) => /^ffmpeg-/i.test(n)).sort().reverse()) {
        const exe = join(pacotes, p, v, 'bin', 'ffmpeg.exe')
        if (existsSync(exe)) return exe
      }
    }
  } catch { /* sem WinGet */ }
  try {
    const out = execFileSync('where', ['ffmpeg'], { encoding: 'utf8', windowsHide: true })
    const l = out.split(/\r?\n/).map((x) => x.trim()).find((x) => x && existsSync(x))
    if (l) return l
  } catch { /* não está no PATH */ }
  return null
}

// ---------- baixar ----------
/** Primeiro hash SHA-256 (64 hex) do texto do `.sha256` (formato "<hash>" ou "<hash> *arquivo"); null se não houver. */
export function extrairSha256(texto: string): string | null {
  const m = /\b([0-9a-f]{64})\b/i.exec(texto)
  return m ? m[1].toLowerCase() : null
}

/** Compara o hash calculado com o publicado (sem diferenciar maiúsculas). */
export function hashConfere(calculado: string, publicado: string | null): boolean {
  return !!publicado && calculado.trim().toLowerCase() === publicado.trim().toLowerCase()
}

async function sha256DoArquivo(caminho: string): Promise<string> {
  const h = createHash('sha256')
  for await (const bloco of createReadStream(caminho)) h.update(bloco as Buffer)
  return h.digest('hex')
}

/** Baixa o ffmpeg "release essentials" do gyan.dev para %APPDATA%\Zenith\ffmpeg. progresso vai de 0 a 1. */
export async function baixarFfmpeg(progresso: (p: number) => void = () => undefined): Promise<{ ok: boolean; erro?: string }> {
  const base = pastaFfmpeg()
  const zip = join(base, 'ffmpeg.zip')
  const tmp = join(base, 'extraido')
  try {
    await mkdir(base, { recursive: true })
    await rm(tmp, { recursive: true, force: true })
    const r = await fetch(URL_FFMPEG, { signal: AbortSignal.timeout(LIMITE_DOWNLOAD_MS) }) // vale também para o corpo (a conexão que trava aborta)
    if (!r.ok || !r.body) throw new Error(`o servidor respondeu ${r.status}`)
    const total = Number(r.headers.get('content-length') ?? 0)
    let lido = 0
    const origem = Readable.fromWeb(r.body as never)
    origem.on('data', (c: Buffer) => {
      lido += c.length
      if (total) progresso(Math.min(0.95, (lido / total) * 0.95))
    })
    await pipeline(origem, createWriteStream(zip))
    // Confere o SHA-256 publicado pelo gyan.dev ao lado do arquivo antes de extrair.
    let publicado: string | null = null
    try {
      const rh = await fetch(URL_FFMPEG_SHA256, { signal: AbortSignal.timeout(30_000) })
      if (rh.ok) publicado = extrairSha256(await rh.text())
    } catch { /* tratado abaixo */ }
    if (!publicado) throw new Error('não consegui baixar o hash de verificação (.sha256); o arquivo foi descartado')
    if (!hashConfere(await sha256DoArquivo(zip), publicado)) throw new Error('o arquivo baixado não bate com o hash publicado (SHA-256); foi descartado')
    await mkdir(tmp, { recursive: true })
    await new Promise<void>((res, rej) => {
      const t = spawn('tar', ['-xf', zip, '-C', tmp], { windowsHide: true })
      const limite = setTimeout(() => { t.kill(); rej(new Error('a extração demorou demais')) }, 120_000)
      t.on('exit', () => clearTimeout(limite))
      t.on('error', rej)
      t.on('exit', (c) => (c === 0 ? res() : rej(new Error(`tar saiu com ${c}`))))
    })
    const pasta = readdirSync(tmp).find((n) => existsSync(join(tmp, n, 'bin', 'ffmpeg.exe')))
    if (!pasta) throw new Error('o pacote não trouxe o ffmpeg.exe')
    await rm(join(base, 'bin'), { recursive: true, force: true })
    await rename(join(tmp, pasta, 'bin'), join(base, 'bin'))
    await rm(tmp, { recursive: true, force: true })
    await rm(zip, { force: true })
    progresso(1)
    acharFfmpeg(true)
    return { ok: true }
  } catch (e) {
    await rm(zip, { force: true }).catch(() => undefined)
    return { ok: false, erro: `Não consegui baixar o gravador: ${(e as Error).message}` }
  }
}

// ---------- encoders ----------
/** Encoders de H.264 que o ffmpeg lista (saída de `-encoders`), na ordem de preferência. */
export function encodersListados(saida: string): Encoder[] {
  return ORDEM_ENCODERS.filter((e) => new RegExp(`\\b${e}\\b`).test(saida))
}

function rodar(ffmpeg: string, args: string[], limiteMs: number): Promise<{ codigo: number | null; saida: string }> {
  return new Promise((resolve) => {
    execFile(ffmpeg, args, { windowsHide: true, timeout: limiteMs, encoding: 'utf8', maxBuffer: 8 << 20 }, (err, out, errOut) => {
      const codigo = err ? ((err as NodeJS.ErrnoException & { code?: number }).code as number | undefined) ?? 1 : 0
      resolve({ codigo: typeof codigo === 'number' ? codigo : 1, saida: `${out}\n${errOut}` })
    })
  })
}

let cacheCandidatos: Encoder[] | null = null

/** Encoders que existem E funcionam neste PC (testa 1 quadro), na ordem amf → nvenc → qsv → x264. */
export async function encodersDisponiveis(ffmpeg: string): Promise<Encoder[]> {
  if (cacheCandidatos) return cacheCandidatos
  const lista = encodersListados((await rodar(ffmpeg, ['-hide_banner', '-encoders'], 15000)).saida)
  const bons: Encoder[] = []
  for (const e of lista) {
    if (e === 'libx264') { bons.push(e); continue }
    const r = await rodar(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=black:s=640x360:r=30', '-frames:v', '3', '-pix_fmt', 'yuv420p', '-c:v', e, '-f', 'null', '-'], 15000)
    if (r.codigo === 0) bons.push(e)
  }
  if (!bons.includes('libx264') && lista.length === 0) bons.push('libx264')
  cacheCandidatos = bons
  return bons
}

// ---------- argumentos ----------
export interface OpcoesArgs {
  encoder: Encoder
  /** índice do monitor (ddagrab: saída DXGI; gfxcapture: ordem de EnumDisplayMonitors) */
  monitor?: number
  /** HMONITOR (decimal) do monitor da janela em primeiro plano: gfxcapture usa direto, sem depender de índice */
  hmonitor?: string
  /** capturar uma JANELA pelo título em vez de um monitor (gfxcapture; usado nos testes com janela própria fora da tela) */
  janela?: string
  /** ddagrab (Desktop Duplication) ou gfxcapture (Windows Graphics Capture, o mesmo do OBS; FFmpeg 8+) */
  captura?: 'ddagrab' | 'gfxcapture'
  fps?: number
  /** pasta onde caem seg_000000.ts e lista.csv */
  pastaSegmentos: string
  comAudio: boolean
  /** trocar a captura de tela (testes: testsrc). Os quadros são de software. */
  fonteVideo?: string[]
  segundosPorSegmento?: number
}

export function argsVideoEntrada(o: OpcoesArgs): string[] {
  if (o.fonteVideo) return o.fonteVideo
  if (o.captura === 'gfxcapture') {
    const alvo = o.janela ? `window_title=${o.janela}` : o.hmonitor ? `hmonitor=${o.hmonitor}` : `monitor_idx=${o.monitor ?? 0}`
    return ['-f', 'lavfi', '-i', `gfxcapture=${alvo}:capture_cursor=0:max_framerate=${o.fps ?? 60}`]
  }
  return ['-f', 'lavfi', '-i', `ddagrab=output_idx=${o.monitor ?? 0}:framerate=${o.fps ?? 60}:draw_mouse=0`]
}

/** Opções do encoder + filtro necessário para o tipo de quadro que ele recebe. */
export function argsEncoder(encoder: Encoder, quadrosD3d11: boolean): string[] {
  const gop = ['-g', '120']
  // Os quadros da captura chegam em BGRA na placa de vídeo. O AMF recusa BGRA ("SubmitInput() failed with
  // error 18": nenhum vídeo era gravado) e as conversões na GPU (scale_d3d11, vpp_amf) falham neste driver;
  // baixar e converter para NV12 no processador funciona (testado com gfxcapture + h264_amf, 2026-12-13).
  // Medido (janela própria 1080p, ffmpeg do WinGet): fast_bilinear na conversão BGRA→NV12 custa ~20% menos CPU que o
  // padrão (60 fps: 0,40 contra 0,51 núcleo; 30 fps ~0,29). `format=nv12` direto, sem baixar os quadros, não funciona
  // e `-usage lowlatency` não fecha os segmentos (ignora o GOP) nem poupa CPU.
  const paraNv12 = quadrosD3d11 ? ['-vf', 'hwdownload,format=bgra,scale=flags=fast_bilinear,format=nv12'] : []
  switch (encoder) {
    case 'h264_amf':
      return [...paraNv12, '-c:v', 'h264_amf', '-quality', 'quality', '-rc', 'cqp', '-qp_i', '21', '-qp_p', '23', ...gop]
    case 'h264_nvenc':
      return [...paraNv12, '-c:v', 'h264_nvenc', '-preset', 'p5', '-rc', 'constqp', '-qp', '22', ...gop]
    case 'h264_qsv':
      return [...(quadrosD3d11 ? ['-vf', 'hwmap=derive_device=qsv,format=qsv'] : ['-vf', 'format=nv12']), '-c:v', 'h264_qsv', '-global_quality', '22', ...gop]
    default:
      return ['-vf', quadrosD3d11 ? 'hwdownload,format=bgra,format=yuv420p' : 'format=yuv420p', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23', ...gop]
  }
}

export function construirArgs(o: OpcoesArgs): string[] {
  const d3d11 = !o.fonteVideo
  const seg = String(o.segundosPorSegmento ?? 2)
  const args = ['-hide_banner', '-loglevel', 'warning', '-y', ...argsVideoEntrada(o)]
  // Sem use_wallclock_as_timestamps: com ele o áudio não chegava ao muxer (carimbos incompatíveis com o vídeo).
  // O tempo vem das amostras; o main completa com silêncio para o fluxo nunca parar.
  if (o.comAudio) args.push('-f', 'f32le', '-ar', '48000', '-ac', '2', '-i', 'pipe:3')
  args.push('-map', '0:v')
  if (o.comAudio) args.push('-map', '1:a', '-c:a', 'aac', '-b:a', '160k', '-af', 'aresample=async=1')
  args.push(...argsEncoder(o.encoder, d3d11))
  args.push(
    '-f', 'segment', '-segment_time', seg, '-segment_format', 'mpegts', '-reset_timestamps', '0',
    '-segment_list', join(o.pastaSegmentos, 'lista.csv'), '-segment_list_type', 'csv',
    join(o.pastaSegmentos, 'seg_%06d.ts')
  )
  return args
}
