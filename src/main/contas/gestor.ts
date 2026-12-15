// Gestor das contas conectadas: guarda credenciais no cofre e coordena as sincronizações.
import { ajuste, definirAjuste } from '../banco'
import { guardarSegredo, lerSegredo } from './cofre'
import { sincronizarBibliotecaSteam, sincronizarConquistasSteam, validarCredSteam, type CredSteam } from './steam'
import { contaSteamLocal } from '../lojas/steam'
import { BrowserWindow, session } from 'electron'
import { abrirLogin, textoDaPagina } from './login'
import { registrar } from '../log'
import type { EstadoContas, ProgressoSinc } from '../../compartilhado/tipos'
import { URL_LOGIN_EPIC, codigoDaPaginaEpic, renovarEpic, sincronizarBibliotecaEpic, trocarCodigoEpic, type TokensEpic } from './epic'
import { REDIRECT_XBOX, codigoDaUrlXbox, renovarXbox, sincronizarBibliotecaXbox, sincronizarConquistasXbox, trocarCodigoXbox, urlLoginXbox, type TokensXbox } from './xbox'
import { URL_LOGIN_GOG, codigoDaUrlGog, renovarGog, sincronizarBibliotecaGog, sincronizarConquistasGog, trocarCodigoGog, type TokensGog } from './gog'

type LojaLogin = 'epic' | 'gog' | 'xbox'
function lerTokens<T>(loja: LojaLogin): T | null {
  const t = lerSegredo(`${loja}:tokens`)
  try {
    return t ? (JSON.parse(t) as T) : null
  } catch {
    return null
  }
}
const guardarTokens = (loja: LojaLogin, t: object | null) => guardarSegredo(`${loja}:tokens`, t ? JSON.stringify(t) : null)

/** Uma renovação por loja por vez: as lojas trocam o refresh token a cada uso, então duas renovações juntas invalidariam uma à outra. */
const renovando = new Map<LojaLogin, Promise<unknown>>()
export function renovarUmaVez<T>(loja: LojaLogin, fazer: () => Promise<T>): Promise<T> {
  const atual = renovando.get(loja) as Promise<T> | undefined
  if (atual) return atual
  const p = fazer().finally(() => renovando.delete(loja))
  renovando.set(loja, p)
  return p
}

/** Tokens válidos por mais 2 min (renova e guarda o novo refresh token, que as lojas trocam a cada uso). */
async function tokensEpic(): Promise<TokensEpic | null> {
  const t = lerTokens<TokensEpic>('epic')
  if (!t) return null
  if (t.expiraEm > Date.now() + 120_000) return t
  return renovarUmaVez('epic', async () => {
    const atual = lerTokens<TokensEpic>('epic') ?? t // outra chamada pode ter acabado de renovar
    if (atual.expiraEm > Date.now() + 120_000) return atual
    const n = await renovarEpic(atual)
    guardarTokens('epic', n)
    return n
  })
}
async function tokensGog(): Promise<TokensGog | null> {
  const t = lerTokens<TokensGog>('gog')
  if (!t) return null
  if (t.expiraEm > Date.now() + 120_000) return t
  return renovarUmaVez('gog', async () => {
    const atual = lerTokens<TokensGog>('gog') ?? t
    if (atual.expiraEm > Date.now() + 120_000) return atual
    const n = { ...atual, ...(await renovarGog(atual)) }
    guardarTokens('gog', n)
    return n
  })
}

async function tokensXbox(): Promise<TokensXbox | null> {
  const t = lerTokens<TokensXbox>('xbox')
  const clientId = ajuste('xbox:client_id')
  if (!t || !clientId) return null
  const folga = Date.now() + 120_000
  if (t.expiraEm > folga && t.xstsExpiraEm > folga) return t
  return renovarUmaVez('xbox', async () => {
    const atual = lerTokens<TokensXbox>('xbox') ?? t
    const f = Date.now() + 120_000
    if (atual.expiraEm > f && atual.xstsExpiraEm > f) return atual
    const n = await renovarXbox(clientId, atual)
    guardarTokens('xbox', n)
    return n
  })
}

/** Xbox: usa o app que ele registrou no Azure (client id público, guardado em ajustes). */
export async function conectarXbox(clientId: string, pai?: BrowserWindow | null): Promise<{ ok: boolean; erro?: string }> {
  clientId = clientId.trim()
  if (!/^[0-9a-f-]{36}$/i.test(clientId)) return { ok: false, erro: 'O ID do aplicativo tem o formato 00000000-0000-0000-0000-000000000000.' }
  definirAjuste('xbox:client_id', clientId)
  const codigo = await abrirLogin(
    { url: urlLoginXbox(clientId), titulo: 'Entrar no Xbox', particao: 'persist:login-xbox', extrair: async (url) => codigoDaUrlXbox(url) },
    pai
  )
  if (!codigo) return { ok: false, erro: 'Login cancelado.' }
  registrar('xbox: trocando o código pelo acesso')
  try {
    const t = await trocarCodigoXbox(clientId, codigo)
    guardarTokens('xbox', t)
    definirAjuste('xbox:nome', t.gamertag ?? null)
    return { ok: true }
  } catch (e) {
    registrar('xbox: login falhou', e as Error)
    const msg = (e as Error).message
    return {
      ok: false,
      erro: /invalid_client|unauthorized_client|redirect/i.test(msg)
        ? `A Microsoft recusou o app: confira o ID, o redirect (${REDIRECT_XBOX}) e "Permitir fluxos de clientes públicos". Detalhe: ${msg}`
        : `O Xbox recusou o login: ${msg}`
    }
  }
}

/** Abre a página de login da loja; quando a pessoa entra, troca o código pelo token e guarda no cofre. */
export async function conectarLoja(loja: 'epic' | 'gog', pai?: BrowserWindow | null): Promise<{ ok: boolean; erro?: string }> {
  const codigo =
    loja === 'epic'
      ? await abrirLogin(
          {
            url: URL_LOGIN_EPIC,
            titulo: 'Entrar na Epic Games',
            particao: 'persist:login-epic',
            extrair: async (url, win) => (url.includes('/id/api/redirect') ? codigoDaPaginaEpic(await textoDaPagina(win)) : null)
          },
          pai
        )
      : await abrirLogin(
          { url: URL_LOGIN_GOG, titulo: 'Entrar na GOG', particao: 'persist:login-gog', extrair: async (url) => codigoDaUrlGog(url) },
          pai
        )
  if (!codigo) return { ok: false, erro: 'Login cancelado.' }
  registrar(`${loja}: trocando o código pelo acesso`)
  try {
    if (loja === 'epic') {
      const t = await trocarCodigoEpic(codigo)
      guardarTokens('epic', t)
      definirAjuste('epic:nome', t.displayName ?? null)
    } else {
      const t = await trocarCodigoGog(codigo)
      guardarTokens('gog', t)
      definirAjuste('gog:nome', t.nome ?? null)
      definirAjuste('gog:avatar', t.avatar ?? null)
    }
    return { ok: true }
  } catch (e) {
    registrar(`${loja}: troca do código falhou`, e as Error)
    return { ok: false, erro: `A ${loja === 'epic' ? 'Epic' : 'GOG'} recusou o login: ${(e as Error).message}` }
  }
}

export function desconectarLoja(loja: LojaLogin): void {
  guardarTokens(loja, null)
  for (const k of ['nome', 'avatar', 'ultima_sinc', 'erro', 'gamerscore']) definirAjuste(`${loja}:${k}`, null)
  // Cookies e sessão da janela de login: senão o próximo "entrar" já abriria logado na conta antiga.
  try {
    void session.fromPartition(`persist:login-${loja}`).clearStorageData().catch(() => undefined)
  } catch {
    /* sem Electron (testes) */
  }
}

/** Quando foi a sincronização mais antiga entre as contas conectadas (0 = alguma nunca sincronizou ou não há contas). */
export function ultimaSincContas(): number {
  const datas: number[] = []
  if (credSteam()) datas.push(Number(ajuste('steam:ultima_sinc')) || 0)
  for (const l of ['epic', 'gog', 'xbox'] as const) if (lerTokens(l)) datas.push(Number(ajuste(`${l}:ultima_sinc`)) || 0)
  return datas.length ? Math.min(...datas) : 0
}

export const algumaConta = () => !!(credSteam() || lerTokens('epic') || lerTokens('gog') || lerTokens('xbox'))

export function credSteam(): CredSteam | null {
  const chave = lerSegredo('steam:chave')
  const steamId = ajuste('steam:id')
  return chave && steamId ? { chave, steamId } : null
}

export function estadoContas(): EstadoContas {
  const c = credSteam()
  return {
    steam: c
      ? {
          conectada: true,
          steamId: c.steamId,
          nomePerfil: ajuste('steam:nome') ?? undefined,
          avatar: ajuste('steam:avatar') ?? undefined,
          ultimaSinc: Number(ajuste('steam:ultima_sinc')) || undefined
        }
      : { conectada: false },
    epic: estadoLoja('epic'),
    gog: estadoLoja('gog'),
    xbox: {
      ...estadoLoja('xbox'),
      gamerscore: Number(ajuste('xbox:gamerscore')) || undefined,
      clientId: ajuste('xbox:client_id') ?? undefined,
      incluirGamePass: ajuste('xbox:incluir_gamepass') === '1'
    }
  }
}

function estadoLoja(loja: LojaLogin) {
  const t = lerTokens<{ expiraEm: number }>(loja)
  return t
    ? {
        conectada: true,
        nomePerfil: ajuste(`${loja}:nome`) ?? undefined,
        avatar: ajuste(`${loja}:avatar`) ?? undefined,
        ultimaSinc: Number(ajuste(`${loja}:ultima_sinc`)) || undefined,
        erro: ajuste(`${loja}:erro`) ?? undefined
      }
    : { conectada: false }
}

/** Conecta a Steam. Sem SteamID informado, usa a conta logada no cliente da Steam deste PC. */
export async function conectarSteam(chave: string, steamId?: string): Promise<{ ok: boolean; erro?: string }> {
  chave = chave.trim()
  if (!/^[0-9A-F]{32}$/i.test(chave)) return { ok: false, erro: 'A chave tem 32 letras e números (0-9, A-F).' }
  const id = steamId?.trim() || (await contaSteamLocal()).steamId64
  if (!id) return { ok: false, erro: 'Não achei a conta logada na Steam deste PC. Informe o SteamID64.' }
  const v = await validarCredSteam({ chave, steamId: id })
  if (!v.ok) return { ok: false, erro: v.erro }
  guardarSegredo('steam:chave', chave)
  definirAjuste('steam:id', id)
  definirAjuste('steam:nome', v.nomePerfil ?? null)
  definirAjuste('steam:avatar', v.avatar ?? null)
  return { ok: true }
}

export function desconectarSteam(): void {
  guardarSegredo('steam:chave', null)
  for (const k of ['steam:id', 'steam:nome', 'steam:avatar', 'steam:ultima_sinc']) definirAjuste(k, null)
}

let emAndamento: Promise<unknown> | null = null

/** Biblioteca da conta + conquistas. `jogoIds` limita as conquistas a esses jogos (ex.: ao abrir a página de um jogo). */
export function sincronizarContas(op: { jogoIds?: string[]; forcar?: boolean; lojas?: ('steam' | 'epic' | 'gog' | 'xbox')[]; aoProgresso?: (p: ProgressoSinc) => void } = {}): Promise<unknown> {
  const usar = (l: 'steam' | 'epic' | 'gog' | 'xbox') => !op.lojas || op.lojas.includes(l)
  // Já tem uma leitura rodando: se pediram lojas específicas (ex.: acabou de conectar uma), roda depois dela
  // em vez de devolver a que está rodando, que pode não incluir essa loja.
  if (emAndamento && !op.jogoIds) {
    if (!op.lojas) return emAndamento
    return emAndamento.catch(() => {}).then(() => sincronizarContas(op))
  }
  const tarefa = (async () => {
    const erros: string[] = []
    const c = usar('steam') ? credSteam() : null
    let jogosConq = 0
    let erroSteam = false
    if (!op.jogoIds) {
      if (c) {
        op.aoProgresso?.({ etapa: 'biblioteca', feitos: 0, total: 1, loja: 'steam' })
        try {
          await sincronizarBibliotecaSteam(c)
        } catch (e) {
          erroSteam = true
          erros.push(String((e as Error).message ?? e))
        }
      }
      // Epic e GOG: biblioteca da conta (o erro fica guardado para a tela de Contas mostrar)
      for (const [loja, rodar] of [
        ['epic', async () => { const t = await tokensEpic(); if (t) await sincronizarBibliotecaEpic(t); return !!t }],
        ['gog', async () => { const t = await tokensGog(); if (t) await sincronizarBibliotecaGog(t); return !!t }],
        ['xbox', async () => {
          const t = await tokensXbox()
          if (!t) return false
          const r = await sincronizarBibliotecaXbox(t)
          if (r.gamerscore != null) definirAjuste('xbox:gamerscore', String(r.gamerscore))
          return true
        }]
      ] as const) {
        if (!usar(loja) || !lerTokens(loja)) continue
        op.aoProgresso?.({ etapa: 'biblioteca', feitos: 0, total: 1, loja })
        try {
          if (await rodar()) {
            definirAjuste(`${loja}:ultima_sinc`, String(Date.now()))
            definirAjuste(`${loja}:erro`, null)
          }
        } catch (e) {
          const msg = String((e as Error).message ?? e)
          registrar(`${loja}: leitura da biblioteca falhou`, e as Error)
          definirAjuste(`${loja}:erro`, msg)
          erros.push(`${loja}: ${msg}`)
        }
      }
    }
    if (c) {
      const r = await sincronizarConquistasSteam(c, {
        jogoIds: op.jogoIds,
        forcar: op.forcar,
        aoProgresso: (feitos, total) => op.aoProgresso?.({ etapa: 'conquistas', feitos, total, loja: 'steam' })
      })
      erros.push(...r.erros)
      jogosConq += r.jogos
      if (!op.jogoIds && !erroSteam && r.erros.length === 0) definirAjuste('steam:ultima_sinc', String(Date.now()))
    }
    try {
      const idsGog = op.jogoIds?.filter((id) => id.startsWith('gog:'))
      const tg = usar('gog') && (!op.jogoIds || idsGog!.length > 0) ? await tokensGog() : null
      if (tg) {
        const r = await sincronizarConquistasGog(tg, {
          jogoIds: idsGog,
          forcar: op.forcar,
          aoProgresso: (feitos, total) => op.aoProgresso?.({ etapa: 'conquistas', feitos, total, loja: 'gog' })
        })
        erros.push(...r.erros.map((e) => `gog: ${e}`))
        jogosConq += r.jogos
      }
    } catch (e) {
      erros.push(`gog: ${(e as Error).message}`)
    }
    try {
      const idsXbox = op.jogoIds?.filter((id) => id.startsWith('xbox:'))
      const tx = usar('xbox') && (!op.jogoIds || idsXbox!.length > 0) ? await tokensXbox() : null
      if (tx) {
        const r = await sincronizarConquistasXbox(tx, {
          jogoIds: idsXbox,
          forcar: op.forcar,
          aoProgresso: (feitos, total) => op.aoProgresso?.({ etapa: 'conquistas', feitos, total, loja: 'xbox' })
        })
        erros.push(...r.erros.map((e) => `xbox: ${e}`))
        jogosConq += r.jogos
      }
    } catch (e) {
      erros.push(`xbox: ${(e as Error).message}`)
    }
    op.aoProgresso?.({ etapa: 'fim', feitos: jogosConq, total: jogosConq })
    return { ok: true, erros }
  })()
  if (!op.jogoIds) {
    emAndamento = tarefa
    tarefa.catch(() => undefined).finally(() => (emAndamento = null))
  }
  return tarefa
}
