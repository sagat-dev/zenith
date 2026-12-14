// Posição dos painéis arrastáveis do overlay (parte pura, testada).
export interface Pos { x: number; y: number }
export interface Tam { w: number; h: number }

/** Mantém o painel dentro da tela: pelo menos `minimo` px do painel (cabeçalho) sempre visíveis. */
export function limitarPosicao(p: Pos, painel: Tam, tela: Tam, minimo = 60): Pos {
  const maxX = Math.max(0, tela.w - Math.min(minimo, painel.w))
  const maxY = Math.max(0, tela.h - Math.min(minimo, painel.h))
  const minX = -(painel.w - Math.min(minimo, painel.w))
  const num = (v: number, a: number, b: number) => Math.min(Math.max(Number.isFinite(v) ? v : 0, a), b)
  return { x: Math.round(num(p.x, minX, maxX)), y: Math.round(num(p.y, 0, maxY)) }
}

export function lerPosicaoGuardada(txt: string | null): Pos | null {
  if (!txt) return null
  try {
    const o = JSON.parse(txt)
    return Number.isFinite(o?.x) && Number.isFinite(o?.y) ? { x: o.x, y: o.y } : null
  } catch { return null }
}
