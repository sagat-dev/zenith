// Constantes da interface. Os jogos vêm do processo principal (estado.ts).
// CONQ_P3R é exemplo: só aparece nas prévias do overlay e da sincronização até a Fase 2.
import type { Loja, Status } from '../../compartilhado/tipos'
export type { Loja, Status }

export const LOJAS: Record<Loja, { nome: string; cor: string }> = {
  steam: { nome: 'Steam', cor: '#66c0f4' },
  epic: { nome: 'Epic', cor: '#e6e8ec' },
  gog: { nome: 'GOG', cor: '#a78bfa' },
  xbox: { nome: 'Xbox', cor: '#4ade80' },
  ea: { nome: 'EA', cor: '#f87171' },
  ubisoft: { nome: 'Ubisoft', cor: '#60a5fa' },
  rockstar: { nome: 'Rockstar', cor: '#fbbf24' },
  modrinth: { nome: 'Modrinth', cor: '#34d399' },
  port: { nome: 'Port', cor: '#94a3b8' }
}

/** Nome da loja para exibir; id desconhecido volta como veio. */
export const nomeLoja = (id: string): string => (LOJAS as Record<string, { nome: string }>)[id]?.nome ?? id

export const STATUS: Record<Status, string> = {
  jogando: 'Jogando',
  backlog: 'Backlog',
  zerado: 'Zerado',
  completo: '100%'
}

export function arteSteam(appId: number, tipo: 'capa' | 'heroi' | 'logo'): string {
  // servido pelo processo principal (cache local da Steam → CDN → header), ver src/main/protocoloArte.ts
  return `zarte://app/${appId}/${tipo}`
}

export interface Conquista {
  nome: string
  desc: string
  feita?: string // data
  pct: number // % global
  icone: 'trofeu' | 'espada' | 'escudo' | 'coroa' | 'chama' | 'bandeira' | 'raio' | 'olho' | 'estrela'
  cor: string
}

export const CONQ_P3R: Conquista[] = [
  { nome: 'Senhor do Tártaro', desc: 'Chegue ao topo do Tártaro.', feita: '12/12/2026', pct: 3.1, icone: 'coroa', cor: '#3b82f6' },
  { nome: 'Laços Inquebráveis', desc: 'Leve um Social Link ao nível máximo.', feita: '08/12/2026', pct: 41.8, icone: 'escudo', cor: '#6366f1' },
  { nome: 'Tudo ou Nada', desc: 'Faça um All-Out Attack que derrote 5 inimigos.', feita: '02/12/2026', pct: 22.4, icone: 'raio', cor: '#0ea5e9' },
  { nome: 'Lua Cheia', desc: 'Vença a batalha da lua cheia de outubro.', feita: '29/11/2026', pct: 58.0, icone: 'olho', cor: '#8b5cf6' },
  { nome: 'Compêndio Completo', desc: 'Registre todas as Personas no Compêndio.', pct: 1.9, icone: 'estrela', cor: '#f5c451' },
  { nome: 'Fome de Batalha', desc: 'Vença 1.000 batalhas.', pct: 12.6, icone: 'espada', cor: '#3b82f6' },
  { nome: 'Coração em Chamas', desc: 'Derrote Elizabeth.', pct: 0.8, icone: 'chama', cor: '#ef4444' }
]

