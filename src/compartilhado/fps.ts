// Contador de FPS: partes puras (cores por faixa, texto do HUD, leitura das linhas do helper, posição no canto).
import type { CantoFps, DadosFps } from './tipos'

export const CANTOS: { id: CantoFps; nome: string }[] = [
  { id: 'se', nome: 'Superior esquerdo' },
  { id: 'sd', nome: 'Superior direito' },
  { id: 'ie', nome: 'Inferior esquerdo' },
  { id: 'id', nome: 'Inferior direito' }
]
export const CANTO_PADRAO: CantoFps = 'se'
export const eCanto = (v: unknown): v is CantoFps => v === 'se' || v === 'sd' || v === 'ie' || v === 'id'

export const SEM_DADOS: DadosFps = { fps: null, gpuUso: null, gpuTemp: null, gpuHotspot: null, vram: null, cpuUso: null, ram: null }

/** Cor do número grande: >=60 verde, 30-59 amarelo, <30 vermelho suave; sem valor = cinza. */
export function corFps(fps: number | null): string {
  if (fps == null || !(fps > 0)) return '#8b93a1'
  if (fps >= 60) return '#4ade80'
  if (fps >= 30) return '#facc15'
  return '#f87171'
}

export const textoFps = (fps: number | null): string => (fps != null && fps > 0 ? String(Math.round(fps)) : '—')

const n1 = (v: number): string => v.toFixed(1).replace('.', ',')
const int = (v: number): string => String(Math.round(v))

/** Linhas de baixo do HUD; o que veio null some. */
export function linhasHud(d: DadosFps): string[] {
  const l: string[] = []
  const gpu: string[] = []
  if (d.gpuUso != null) gpu.push(`${int(d.gpuUso)}%`)
  if (d.gpuTemp != null) gpu.push(`${int(d.gpuTemp)} °C`)
  if (gpu.length) l.push(`GPU ${gpu.join(' · ')}`)
  if (d.vram != null) l.push(`VRAM ${n1(d.vram / 1024)} GB`)
  if (d.cpuUso != null) l.push(`CPU ${int(d.cpuUso)}%`)
  if (d.ram != null) l.push(`RAM ${n1(d.ram / 1024)} GB`)
  return l
}

function numOuNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

export type LinhaHelper =
  | { tipo: 'pronto'; gpu: string }
  | { tipo: 'erro'; erro: string }
  | { tipo: 'dados'; dados: DadosFps }

/** Uma linha JSON do stdout do helper; null se não for uma linha válida. */
export function lerLinhaHelper(linha: string): LinhaHelper | null {
  const t = linha.trim()
  if (!t.startsWith('{')) return null
  let o: Record<string, unknown>
  try { o = JSON.parse(t) } catch { return null }
  if (typeof o.erro === 'string') return { tipo: 'erro', erro: o.erro }
  if (o.pronto === true) return { tipo: 'pronto', gpu: typeof o.gpu === 'string' ? o.gpu : '' }
  if (!('fps' in o)) return null
  return {
    tipo: 'dados',
    dados: {
      fps: numOuNull(o.fps), gpuUso: numOuNull(o.gpuUso), gpuTemp: numOuNull(o.gpuTemp), gpuHotspot: numOuNull(o.gpuHotspot),
      vram: numOuNull(o.vram), cpuUso: numOuNull(o.cpuUso), ram: numOuNull(o.ram)
    }
  }
}

export const HUD_LARGURA = 176
export const HUD_ALTURA = 136
export const HUD_MARGEM = 12

/** Posição da janela do HUD no canto escolhido de um monitor (bounds em coordenadas globais). */
export function posicaoHud(canto: CantoFps, b: { x: number; y: number; width: number; height: number }, w = HUD_LARGURA, h = HUD_ALTURA, m = HUD_MARGEM): { x: number; y: number } {
  const x = canto === 'se' || canto === 'ie' ? b.x + m : b.x + b.width - w - m
  const y = canto === 'se' || canto === 'sd' ? b.y + m : b.y + b.height - h - m
  return { x, y }
}

export type AcaoAtalhoFps = 'mostrar' | 'esconder' | 'parar' | 'iniciar'

/**
 * O que Shift+F2 faz: com o HUD já criado só mostra/esconde (instantâneo); sem jogo aberto, esconder desliga o helper de vez
 * (RAM); sem helper, cria o HUD na hora e inicia o helper.
 */
export function acaoDoAtalhoFps(e: { helperRodando: boolean; hudExiste: boolean; hudVisivel: boolean; jogoAberto: boolean }): AcaoAtalhoFps {
  if (!e.helperRodando || !e.hudExiste) return 'iniciar'
  if (!e.hudVisivel) return 'mostrar'
  return e.jogoAberto ? 'esconder' : 'parar'
}
