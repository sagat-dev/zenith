// Fachada da gravação: despacha para o gravador do Zenith (padrão) ou para o OBS (`ajustes gravacao:motor`).
import { ajuste } from './banco'
import type { EstadoObs } from '../compartilhado/tipos'
import * as obs from './obs'
import * as zenith from './gravador/motor'

type Resultado = { ok: boolean; erro?: string; arquivo?: string }

export const motorAtual = (): 'zenith' | 'obs' => (ajuste('gravacao:motor') === 'obs' ? 'obs' : 'zenith')

export async function alternarGravacao(): Promise<Resultado> {
  return motorAtual() === 'obs' ? obs.alternarGravacao() : zenith.alternarGravacao()
}
export async function gravar(): Promise<Resultado> {
  return motorAtual() === 'obs' ? obs.gravar() : zenith.gravar()
}
export async function parar(): Promise<Resultado> {
  return motorAtual() === 'obs' ? obs.parar() : zenith.parar()
}
export async function salvarReplay(): Promise<Resultado> {
  return motorAtual() === 'obs' ? obs.salvarReplay() : zenith.salvarReplay()
}
export async function print(): Promise<Resultado> {
  return motorAtual() === 'obs' ? obs.print() : zenith.print()
}

export async function estadoGravacao(): Promise<EstadoObs> {
  if (motorAtual() === 'obs') {
    const e = await obs.estadoObs()
    const z = zenith.estadoZenith()
    return { ...e, motor: 'obs', ffmpeg: z.ffmpeg, replaySegundos: z.replaySegundos, replayAuto: z.replayAuto, baixando: z.baixando }
  }
  return zenith.estadoZenith()
}

export { gravacoesDoJogo } from './gravador/arquivos'
