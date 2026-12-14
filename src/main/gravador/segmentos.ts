// Gerência dos segmentos de captura (seg_NNNNNN.ts + lista.csv escrita pelo ffmpeg).
import { spawn } from 'child_process'
import { createReadStream, createWriteStream, existsSync, readFileSync } from 'fs'
import { unlink } from 'fs/promises'
import { basename, join } from 'path'

export interface Seg { idx: number; arquivo: string; ini: number; fim: number }

/** Linhas do csv do ffmpeg: nome,início,fim (só os segmentos já fechados). */
export function lerLista(csv: string, pasta: string): Seg[] {
  const out: Seg[] = []
  for (const linha of csv.split(/\r?\n/)) {
    const p = linha.trim().split(',')
    if (p.length < 3) continue
    const nome = basename(p[0].replace(/^"|"$/g, ''))
    const m = nome.match(/seg_(\d+)\.ts$/)
    const ini = Number(p[1])
    const fim = Number(p[2])
    if (!m || Number.isNaN(ini) || Number.isNaN(fim)) continue
    out.push({ idx: Number(m[1]), arquivo: join(pasta, nome), ini, fim })
  }
  return out.sort((a, b) => a.idx - b.idx)
}

export function lerListaDoDisco(pasta: string): Seg[] {
  try {
    return lerLista(readFileSync(join(pasta, 'lista.csv'), 'utf8'), pasta)
  } catch {
    return []
  }
}

/** Mais velhos que replay+6 s, exceto os da gravação em andamento (idx >= marcado). */
export function segmentosParaApagar(lista: Seg[], replayS: number, marcado: number | null): Seg[] {
  if (!lista.length) return []
  const ultimo = lista[lista.length - 1].fim
  return lista.filter((s) => s.fim < ultimo - (replayS + 6) && (marcado === null || s.idx < marcado))
}

/**
 * Pastas de captura que sobraram de execuções antigas (travou, fechou à força): tudo que não é uma das pastas em uso.
 * As `falhou_*` (gravação que não conseguiu montar o .mp4) ficam por 7 dias para o usuário recuperar.
 */
export function pastasOrfas(entradas: { nome: string; mtimeMs: number }[], agora: number, poupar: string[] = [], diasFalhou = 7): string[] {
  return entradas
    .filter((e) => !poupar.includes(e.nome))
    .filter((e) => !(e.nome.startsWith('falhou_') && agora - e.mtimeMs < diasFalhou * 86_400_000))
    .map((e) => e.nome)
}

/** Os fechados que cobrem os últimos `replayS` segundos (no mínimo 1). */
export function segmentosDoReplay(lista: Seg[], replayS: number): Seg[] {
  if (!lista.length) return []
  const ultimo = lista[lista.length - 1].fim
  const sel = lista.filter((s) => s.fim > ultimo - replayS)
  return sel.length ? sel : [lista[lista.length - 1]]
}

/** Da marca até o fim. */
export function segmentosDaGravacao(lista: Seg[], marcado: number): Seg[] {
  return lista.filter((s) => s.idx >= marcado)
}

export async function apagarSegmentos(segs: Seg[]): Promise<void> {
  for (const s of segs) await unlink(s.arquivo).catch(() => undefined)
}

export function textoConcat(arquivos: string[]): string {
  return arquivos.map((a) => `file '${a.replace(/\\/g, '/').replace(/'/g, "'\\''")}'`).join('\n') + '\n'
}

/** Limite para o ffmpeg remuxar (ou a lista de segmentos junta) antes de ser morto. */
export const LIMITE_FFMPEG_MS = 120_000

/**
 * Até onde `limparAntigos` NÃO pode apagar: da marca em diante enquanto grava OU enquanto a gravação está sendo
 * salva (`salvando`: o parar() espera o segmento fechar e a limpeza de 3 s não pode comer o começo da gravação).
 * null = pode apagar tudo que passou do replay.
 */
export function marcaDeLimpeza(gravando: boolean, salvando: boolean, marcado: number): number | null {
  return gravando || salvando ? marcado : null
}

/** Cola os arquivos, na ordem, num só (MPEG-TS junta por bytes), por stream: sem limite de tamanho nem de linha de comando. */
export async function juntarPorBytes(arquivos: string[], destino: string): Promise<void> {
  const saida = createWriteStream(destino)
  let falhaSaida: Error | null = null
  saida.on('error', (e) => { falhaSaida = e })
  try {
    for (const a of arquivos) {
      await new Promise<void>((res, rej) => {
        if (falhaSaida) return rej(falhaSaida)
        const ent = createReadStream(a)
        ent.once('error', rej)
        ent.once('end', res)
        ent.pipe(saida, { end: false })
      })
    }
    await new Promise<void>((res, rej) => {
      if (falhaSaida) return rej(falhaSaida)
      saida.once('error', rej)
      saida.end(res)
    })
  } catch (e) {
    saida.destroy()
    throw e
  }
}

/** Roda o ffmpeg com limite de tempo (mata se passar). */
function rodarComLimite(ffmpeg: string, args: string[], limiteMs: number): Promise<{ codigo: number | null; log: string; estourou: boolean; erro?: string }> {
  return new Promise((resolve) => {
    let log = ''
    let estourou = false
    const p = spawn(ffmpeg, args, { windowsHide: true })
    const t = setTimeout(() => { estourou = true; p.kill() }, limiteMs)
    p.stderr.on('data', (d) => (log = (log + d).slice(-2000)))
    p.on('error', (e) => { clearTimeout(t); resolve({ codigo: null, log, estourou, erro: e.message }) })
    p.on('exit', (c) => { clearTimeout(t); resolve({ codigo: c, log, estourou }) })
  })
}

/** Junta os segmentos (cópia, sem recodificar) num mp4. */
export async function concatenar(ffmpeg: string, segs: Seg[], saida: string, limiteMs = LIMITE_FFMPEG_MS): Promise<{ ok: boolean; erro?: string }> {
  const existentes = segs.filter((s) => existsSync(s.arquivo))
  if (!existentes.length) return { ok: false, erro: 'Não há nada guardado ainda.' }
  // Segmentos MPEG-TS juntam bem por bytes (o demuxer concat perdia o áudio: parâmetros não sondados). Antes usava o
  // protocolo `concat:a|b|c`, que estourava a linha de comando do Windows com ~14 min; agora os bytes vão por stream
  // para UM arquivo temporário e o ffmpeg só remuxa esse arquivo.
  const juntado = saida + '.juntado.ts'
  try {
    await juntarPorBytes(existentes.map((x) => x.arquivo), juntado)
    const r = await rodarComLimite(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', juntado, '-map', '0:v', '-map', '0:a?', '-c', 'copy', '-bsf:a', 'aac_adtstoasc', '-movflags', '+faststart', saida], limiteMs)
    if (r.erro) return { ok: false, erro: r.erro }
    if (r.estourou) return { ok: false, erro: 'O ffmpeg demorou demais para juntar o vídeo e foi interrompido.' }
    return r.codigo === 0 && existsSync(saida) ? { ok: true } : { ok: false, erro: `O ffmpeg não conseguiu juntar o vídeo. ${r.log.slice(-200)}` }
  } catch (e) {
    return { ok: false, erro: `Não consegui juntar os pedaços do vídeo: ${(e as Error).message}` }
  } finally {
    await unlink(juntado).catch(() => undefined)
  }
}
