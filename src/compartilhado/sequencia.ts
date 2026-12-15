// Sequência de dias seguidos jogando (função pura; usada pelas Estatísticas e pelo perfil).

const chaveDia = (d: Date): string => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`

export interface Sequencia {
  /** dias seguidos terminando hoje ou ontem (0 se parou antes) */
  atual: number
  /** maior sequência de todo o histórico */
  maior: number
}

/** `inicios` = instantes (ms) de início das sessões. Dias pelo calendário local; `agora` é injetável para teste. */
export function calcularSequencia(inicios: number[], agora: Date = new Date()): Sequencia {
  const dias = new Set<string>()
  const tempos: number[] = []
  for (const t of inicios) {
    if (!Number.isFinite(t)) continue
    const d = new Date(t)
    const k = chaveDia(d)
    if (!dias.has(k)) {
      dias.add(k)
      tempos.push(new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime())
    }
  }
  if (!tempos.length) return { atual: 0, maior: 0 }

  // atual: conta para trás a partir de hoje; hoje sem jogo não quebra (ainda dá tempo), mas ontem sem jogo quebra
  let atual = 0
  for (let i = 0; i < 4000; i++) {
    const k = chaveDia(new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - i))
    if (dias.has(k)) atual++
    else if (i > 0) break
  }

  // maior: varre os dias distintos em ordem; "dia seguinte" pelo calendário (não por 24 h, por causa do horário de verão)
  tempos.sort((a, b) => a - b)
  let maior = 1
  let corrente = 1
  for (let i = 1; i < tempos.length; i++) {
    const anterior = new Date(tempos[i - 1])
    const seguinte = chaveDia(new Date(anterior.getFullYear(), anterior.getMonth(), anterior.getDate() + 1))
    corrente = chaveDia(new Date(tempos[i])) === seguinte ? corrente + 1 : 1
    if (corrente > maior) maior = corrente
  }
  return { atual, maior: Math.max(maior, atual) }
}
