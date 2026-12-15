// Tipos e regras puras do perfil (sem electron: testável direto). Chaves guardadas na tabela `ajustes`.
import type { ConquistaUI, JogoUI } from './tipos'

export const MAX_NOME = 40
export const MAX_FRASE = 80
export const MAX_VITRINE = 6
export const MAX_ID = 300

export interface ItemVitrine {
  tipo: 'conquista' | 'jogo'
  /** jogo: id do jogo. conquista: `<jogoId>|<plataforma>|<apiNome>` (ver idConquista) */
  id: string
}

export interface PerfilSalvo {
  nome: string
  frase: string
  /** nome do arquivo `perfil_*` em capas (servido por zarte://arquivo/<nome>) ou null */
  avatarArquivo: string | null
  /** arquivo `perfil_*` OU id de um jogo (usa o herói dele) ou null */
  banner: string | null
  jogoFav: string | null
  vitrine: ItemVitrine[]
}

/** Campos aceitos em `perfil:salvar` (parcial). Imagens só entram por `perfil:escolherImagem`; aqui só dá para remover (null) ou apontar o banner para um jogo. */
export interface PerfilParcial {
  nome?: string
  frase?: string
  avatarArquivo?: null
  banner?: string | null
  jogoFav?: string | null
  vitrine?: ItemVitrine[]
}

export const ARQUIVO_PERFIL = /^perfil_[\w.-]+\.(png|jpe?g|webp)$/i

export const idConquista = (jogoId: string, plataforma: string, apiNome: string): string => `${jogoId}|${plataforma}|${apiNome}`

export function lerIdConquista(id: string): { jogoId: string; plataforma: string; apiNome: string } | null {
  const a = id.indexOf('|')
  const b = a < 0 ? -1 : id.indexOf('|', a + 1)
  if (a <= 0 || b <= a + 1 || b === id.length - 1) return null
  return { jogoId: id.slice(0, a), plataforma: id.slice(a + 1, b), apiNome: id.slice(b + 1) }
}

const texto = (v: unknown): v is string => typeof v === 'string'

export type ValidacaoPerfil = { ok: true; valores: PerfilParcial } | { ok: false; erro: string }

/** Valida e normaliza o parcial vindo da interface (nunca confiar no renderer). */
export function validarPerfil(entrada: unknown): ValidacaoPerfil {
  if (!entrada || typeof entrada !== 'object' || Array.isArray(entrada)) return { ok: false, erro: 'Dados do perfil inválidos.' }
  const e = entrada as Record<string, unknown>
  const v: PerfilParcial = {}

  if ('nome' in e) {
    if (!texto(e.nome)) return { ok: false, erro: 'O nome precisa ser um texto.' }
    const nome = e.nome.replace(/\s+/g, ' ').trim()
    if (nome.length > MAX_NOME) return { ok: false, erro: `O nome pode ter até ${MAX_NOME} caracteres.` }
    v.nome = nome
  }
  if ('frase' in e) {
    if (!texto(e.frase)) return { ok: false, erro: 'A frase precisa ser um texto.' }
    const frase = e.frase.replace(/\s+/g, ' ').trim()
    if (frase.length > MAX_FRASE) return { ok: false, erro: `A frase pode ter até ${MAX_FRASE} caracteres.` }
    v.frase = frase
  }
  if ('avatarArquivo' in e) {
    if (e.avatarArquivo !== null) return { ok: false, erro: 'Para trocar o avatar, escolha uma imagem.' }
    v.avatarArquivo = null
  }
  if ('banner' in e) {
    if (e.banner !== null && (!texto(e.banner) || !e.banner || e.banner.length > MAX_ID)) return { ok: false, erro: 'Banner inválido.' }
    // arquivo próprio só entra por escolherImagem; aqui só jogo (id) ou remover
    if (texto(e.banner) && /^perfil_/i.test(e.banner)) return { ok: false, erro: 'Para trocar o banner, escolha uma imagem.' }
    v.banner = e.banner
  }
  if ('jogoFav' in e) {
    if (e.jogoFav !== null && (!texto(e.jogoFav) || !e.jogoFav || e.jogoFav.length > MAX_ID)) return { ok: false, erro: 'Jogo favorito inválido.' }
    v.jogoFav = e.jogoFav
  }
  if ('vitrine' in e) {
    if (!Array.isArray(e.vitrine)) return { ok: false, erro: 'A vitrine precisa ser uma lista.' }
    if (e.vitrine.length > MAX_VITRINE) return { ok: false, erro: `A vitrine cabe até ${MAX_VITRINE} itens.` }
    const vistos = new Set<string>()
    const itens: ItemVitrine[] = []
    for (const it of e.vitrine) {
      if (!it || typeof it !== 'object') return { ok: false, erro: 'Item da vitrine inválido.' }
      const { tipo, id } = it as Record<string, unknown>
      if ((tipo !== 'conquista' && tipo !== 'jogo') || !texto(id) || !id || id.length > MAX_ID) return { ok: false, erro: 'Item da vitrine inválido.' }
      if (tipo === 'conquista' && !lerIdConquista(id)) return { ok: false, erro: 'Conquista da vitrine inválida.' }
      const k = `${tipo}:${id}`
      if (vistos.has(k)) continue // repetido: ignora
      vistos.add(k)
      itens.push({ tipo, id })
    }
    v.vitrine = itens
  }
  return { ok: true, valores: v }
}

/** Lê o JSON de `perfil:vitrine` com tolerância (banco antigo/corrompido vira lista vazia). */
export function lerVitrine(json: string | null | undefined): ItemVitrine[] {
  if (!json) return []
  try {
    const r = validarPerfil({ vitrine: JSON.parse(json) })
    return r.ok ? (r.valores.vitrine ?? []) : []
  } catch {
    return []
  }
}

// ---- o que o main devolve para a interface

export type ConquistaVitrine = ConquistaUI & { id: string; jogoNome: string }

export type ItemVitrineResolvido =
  | { tipo: 'jogo'; id: string; jogo: JogoUI }
  | { tipo: 'conquista'; id: string; conquista: ConquistaVitrine }

export interface ResumoPerfil {
  minutos: number
  jogos: number
  jogos100: number
  conquistas: number
  conquistaRara: (ConquistaUI & { jogoNome: string }) | null
  sequenciaAtual: number
  sequenciaMaior: number
  maisJogado: JogoUI | null
  recentes: JogoUI[]
}

export interface PerfilCompleto {
  nome: string
  /** o nome veio da loja (não foi escrito por ele) */
  nomePadrao: boolean
  frase: string
  /** URL pronta (zarte://arquivo/... ou avatar da loja) ou null */
  avatar: string | null
  avatarProprio: boolean
  /** banner de arquivo próprio (URL zarte) */
  bannerUrl: string | null
  /** banner = herói deste jogo */
  bannerJogo: JogoUI | null
  favorito: JogoUI | null
  vitrine: ItemVitrineResolvido[]
  resumo: ResumoPerfil
}

export interface PerfilMini {
  nome: string
  avatar: string | null
}

export interface ItensVitrine {
  conquistas: ConquistaVitrine[]
  jogos: JogoUI[]
}
