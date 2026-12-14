// Helpers comuns de arquivos de gravação (nomes, pastas, mover, listar), usados pelo OBS e pelo gravador do Zenith.
import { app } from 'electron'
import { existsSync, readdirSync, statSync } from 'fs'
import { copyFile, mkdir, rename, unlink } from 'fs/promises'
import { dirname, join } from 'path'
import type { Gravacao } from '../../compartilhado/tipos'
import { consultar } from '../banco'
import { sessoesAtivas } from '../vigia'

export const pastaGravacoes = (): string => join(app.getPath('videos'), 'Zenith')

// ---------- nomes ----------
export function sanitizar(nome: string, max = 80): string {
  let s = nome
    // eslint-disable-next-line no-control-regex
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
    .replace(/[. ]+$/, '')
  if (/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(s)) s = `_${s}`
  return s || 'Sem nome'
}

const p2 = (n: number) => String(n).padStart(2, '0')
export function carimbo(d: Date): string {
  return `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}-${p2(d.getMinutes())}-${p2(d.getSeconds())}`
}

export function nomeArquivo(jogo: string, tipo: Gravacao['tipo'], data: Date, ext: string): string {
  const marca = tipo === 'replay' ? ' Replay' : tipo === 'print' ? ' Print' : ''
  return `${sanitizar(jogo)}${marca} ${carimbo(data)}${ext.startsWith('.') ? ext : '.' + ext}`
}

export function tipoDoArquivo(nome: string): Gravacao['tipo'] {
  if (/\.(png|jpe?g|bmp|webp)$/i.test(nome)) return 'print'
  if (/ Replay \d{4}-\d{2}-\d{2} \d{2}-\d{2}-\d{2}\.[^.]+$/.test(nome)) return 'replay'
  return 'video'
}

export function jogoAtual(): { id?: string; nome: string } {
  const a = [...sessoesAtivas()].sort((x, y) => y.inicio - x.inicio)[0]
  return a ? { id: a.jogoId, nome: a.nome } : { nome: 'Sem jogo' }
}

export const pastaDoJogo = (nome: string): string => join(pastaGravacoes(), sanitizar(nome))

// ---------- mover arquivo ----------
export const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms))

/** rename; se falhar (outro disco ou arquivo ainda travado pelo OBS), tenta de novo e cai em copy+unlink. */
export async function moverArquivo(origem: string, destino: string, tentativas = 10, espera = 300): Promise<void> {
  await mkdir(dirname(destino), { recursive: true })
  let ultimo: unknown
  for (let i = 0; i < tentativas; i++) {
    try {
      await rename(origem, destino)
      return
    } catch (e) {
      ultimo = e
      if ((e as NodeJS.ErrnoException).code === 'EXDEV') {
        try {
          await copyFile(origem, destino)
          await unlink(origem).catch(() => undefined)
          return
        } catch (e2) {
          ultimo = e2
        }
      }
      await dormir(espera)
    }
  }
  // último recurso: copiar mesmo travado para leitura e tentar apagar depois
  try {
    await copyFile(origem, destino)
    await unlink(origem).catch(() => undefined)
    return
  } catch {
    throw ultimo
  }
}

// ---------- listagem ----------
export function gravacoesDaPasta(pasta: string): Gravacao[] {
  if (!existsSync(pasta)) return []
  const out: Gravacao[] = []
  for (const nome of readdirSync(pasta)) {
    if (!/\.(mp4|mkv|mov|flv|ts|png|jpe?g|webp|bmp)$/i.test(nome)) continue
    try {
      const arquivo = join(pasta, nome)
      const st = statSync(arquivo)
      if (!st.isFile()) continue
      out.push({ arquivo, nome, tipo: tipoDoArquivo(nome), criadaEm: st.mtimeMs, bytes: st.size })
    } catch { /* sumiu */ }
  }
  return out.sort((a, b) => b.criadaEm - a.criadaEm)
}

export function gravacoesDoJogo(jogoId: string): Gravacao[] {
  const nome = consultar<{ nome: string }>('SELECT nome FROM jogos WHERE id = ?', [jogoId])[0]?.nome
  return nome ? gravacoesDaPasta(pastaDoJogo(nome)) : []
}

export function nomeDoJogo(jogoId: string): string | undefined {
  return consultar<{ nome: string }>('SELECT nome FROM jogos WHERE id = ?', [jogoId])[0]?.nome
}

