// Perfil do usuário (um só): guardado em `ajustes` (perfil:*). Imagens escolhidas ficam em userData\capas\perfil_*.ext
// e são servidas pelo ramo `arquivo` do protocolo zarte (que só serve a pasta capas), então protocoloArte.ts não muda.
import { ajuste, consultar, definirAjuste } from './banco'
import { listarJogos } from './biblioteca'
import { resumoConquistas } from './conquistas'
import { apagarArquivoCapa } from './capas'
import { calcularSequencia } from '../compartilhado/sequencia'
import {
  ARQUIVO_PERFIL,
  idConquista,
  lerIdConquista,
  lerVitrine,
  validarPerfil,
  type ConquistaVitrine,
  type ItemVitrineResolvido,
  type ItensVitrine,
  type PerfilCompleto,
  type PerfilMini,
  type PerfilParcial,
  type PerfilSalvo,
  type ResumoPerfil
} from '../compartilhado/perfilTipos'
import type { ConquistaUI, JogoUI } from '../compartilhado/tipos'

const K = {
  nome: 'perfil:nome',
  avatar: 'perfil:avatar',
  banner: 'perfil:banner',
  jogoFav: 'perfil:jogo_fav',
  vitrine: 'perfil:vitrine',
  frase: 'perfil:frase'
} as const

const urlArquivo = (nome: string): string => `zarte://arquivo/${nome}`
const LOJAS_NOME = ['steam', 'epic', 'gog', 'xbox'] as const

export function lerPerfilSalvo(): PerfilSalvo {
  const avatar = ajuste(K.avatar)
  const banner = ajuste(K.banner)
  return {
    nome: ajuste(K.nome) ?? '',
    frase: ajuste(K.frase) ?? '',
    avatarArquivo: avatar && ARQUIVO_PERFIL.test(avatar) ? avatar : null,
    banner: banner || null,
    jogoFav: ajuste(K.jogoFav) || null,
    vitrine: lerVitrine(ajuste(K.vitrine))
  }
}

/** Nome e avatar padrão: o da primeira loja conectada que tem (Steam primeiro). */
function padroesDasLojas(): { nome: string | null; avatar: string | null } {
  let nome: string | null = null
  let avatar: string | null = null
  for (const l of LOJAS_NOME) {
    nome ??= ajuste(`${l}:nome`) || null
    avatar ??= ajuste(`${l}:avatar`) || null
  }
  return { nome, avatar }
}

export function perfilMini(): PerfilMini {
  const s = lerPerfilSalvo()
  const p = padroesDasLojas()
  return { nome: s.nome || p.nome || 'Jogador', avatar: s.avatarArquivo ? urlArquivo(s.avatarArquivo) : p.avatar }
}

function visiveis(): JogoUI[] {
  return listarJogos().filter((j) => !j.oculto)
}

export function resumoPerfil(jogos: JogoUI[] = visiveis()): ResumoPerfil {
  const rc = resumoConquistas()
  const inicios = consultar<{ inicio: number }>('SELECT inicio FROM sessoes').map((s) => s.inicio)
  const seq = calcularSequencia(inicios)
  const comTempo = jogos.filter((j) => j.minutos > 0)
  const maisJogado = comTempo.reduce<JogoUI | null>((m, j) => (!m || j.minutos > m.minutos ? j : m), null)
  const recentes = jogos
    .filter((j) => j.ultimaVez)
    .sort((a, b) => (b.ultimaVez ?? 0) - (a.ultimaVez ?? 0))
    .slice(0, 3)
  return {
    minutos: jogos.reduce((t, j) => t + Math.max(0, j.minutos), 0),
    jogos: jogos.length,
    jogos100: rc.jogos100.length,
    conquistas: rc.feitas,
    conquistaRara: rc.maisRara ?? null,
    sequenciaAtual: seq.atual,
    sequenciaMaior: seq.maior,
    maisJogado,
    recentes
  }
}

function conquistaPorId(id: string, jogos: Map<string, JogoUI>): ConquistaVitrine | null {
  const p = lerIdConquista(id)
  if (!p) return null
  const c = consultar<any>(
    `SELECT jogo_id AS jogoId, plataforma, api_nome AS apiNome, nome, descricao, icone, icone_cinza AS iconeCinza, oculta, desbloqueada_em AS desbloqueadaEm, pct
     FROM conquistas WHERE jogo_id = ? AND plataforma = ? AND api_nome = ? AND desbloqueada_em IS NOT NULL`,
    [p.jogoId, p.plataforma, p.apiNome]
  )[0]
  if (!c) return null
  const limpo: any = { ...c, oculta: !!c.oculta }
  for (const k of Object.keys(limpo)) if (limpo[k] === null) delete limpo[k]
  return { ...(limpo as ConquistaUI), id, jogoNome: jogos.get(p.jogoId)?.nome ?? '' }
}

export function lerPerfil(): PerfilCompleto {
  const s = lerPerfilSalvo()
  const p = padroesDasLojas()
  const lista = visiveis()
  const porId = new Map(lista.map((j) => [j.id, j]))
  const vitrine: ItemVitrineResolvido[] = []
  for (const it of s.vitrine) {
    if (it.tipo === 'jogo') {
      const jogo = porId.get(it.id)
      if (jogo) vitrine.push({ tipo: 'jogo', id: it.id, jogo })
    } else {
      const conquista = conquistaPorId(it.id, porId)
      if (conquista) vitrine.push({ tipo: 'conquista', id: it.id, conquista })
    }
  }
  const bannerArquivo = s.banner && ARQUIVO_PERFIL.test(s.banner) ? s.banner : null
  return {
    nome: s.nome || p.nome || 'Jogador',
    nomePadrao: !s.nome,
    frase: s.frase,
    avatar: s.avatarArquivo ? urlArquivo(s.avatarArquivo) : p.avatar,
    avatarProprio: !!s.avatarArquivo,
    bannerUrl: bannerArquivo ? urlArquivo(bannerArquivo) : null,
    bannerJogo: s.banner && !bannerArquivo ? (porId.get(s.banner) ?? null) : null,
    favorito: s.jogoFav ? (porId.get(s.jogoFav) ?? null) : null,
    vitrine,
    resumo: resumoPerfil(lista)
  }
}

/** Grava o parcial já validado. Valores vazios voltam ao padrão (apagam a chave). Apaga o arquivo de imagem que deixou de valer. */
export async function salvarPerfil(entrada: unknown): Promise<{ ok: true } | { ok: false; erro: string }> {
  const r = validarPerfil(entrada)
  if (!r.ok) return r
  const v: PerfilParcial = r.valores
  if (v.nome !== undefined) definirAjuste(K.nome, v.nome || null)
  if (v.frase !== undefined) definirAjuste(K.frase, v.frase || null)
  if (v.jogoFav !== undefined) definirAjuste(K.jogoFav, v.jogoFav)
  if (v.vitrine !== undefined) definirAjuste(K.vitrine, v.vitrine.length ? JSON.stringify(v.vitrine) : null)
  if (v.avatarArquivo === null) {
    const antigo = ajuste(K.avatar)
    definirAjuste(K.avatar, null)
    if (antigo) await apagarArquivoCapa(urlArquivo(antigo))
  }
  if (v.banner !== undefined) {
    const antigo = ajuste(K.banner)
    definirAjuste(K.banner, v.banner)
    if (antigo && antigo !== v.banner && ARQUIVO_PERFIL.test(antigo)) await apagarArquivoCapa(urlArquivo(antigo))
  }
  return { ok: true }
}

/** Grava o nome do arquivo de uma imagem recém-copiada (avatar/banner) e apaga a anterior. */
export async function definirImagemPerfil(tipo: 'avatar' | 'banner', nome: string): Promise<void> {
  if (!ARQUIVO_PERFIL.test(nome)) throw new Error('Nome de imagem inválido.')
  const chave = tipo === 'avatar' ? K.avatar : K.banner
  const antigo = ajuste(chave)
  definirAjuste(chave, nome)
  if (antigo && antigo !== nome && ARQUIVO_PERFIL.test(antigo)) await apagarArquivoCapa(urlArquivo(antigo))
}

/** Conquistas desbloqueadas (as mais raras primeiro) e jogos, para o seletor da vitrine. Sem LIMIT: as do Xbox vêm sem %
 *  global, ficam no fim da ordem e um limite de 800 escondia as do Minecraft (ele tem ~1000 desbloqueadas). */
export function itensVitrine(): ItensVitrine {
  const lista = visiveis()
  const nomes = new Map(lista.map((j) => [j.id, j.nome]))
  const linhas = consultar<any>(
    `SELECT jogo_id AS jogoId, plataforma, api_nome AS apiNome, nome, descricao, icone, icone_cinza AS iconeCinza, oculta, desbloqueada_em AS desbloqueadaEm, pct
     FROM conquistas WHERE desbloqueada_em IS NOT NULL
     ORDER BY (pct IS NULL), pct ASC, desbloqueada_em DESC`
  )
  const conquistas: ConquistaVitrine[] = []
  for (const c of linhas) {
    if (!nomes.has(c.jogoId)) continue // jogo oculto/removido
    const limpo: any = { ...c, oculta: !!c.oculta }
    for (const k of Object.keys(limpo)) if (limpo[k] === null) delete limpo[k]
    conquistas.push({ ...(limpo as ConquistaUI), id: idConquista(c.jogoId, c.plataforma, c.apiNome), jogoNome: nomes.get(c.jogoId)! })
  }
  return { conquistas, jogos: [...lista].sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR')) }
}
