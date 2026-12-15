// Protocolo zarte://app/<appid>/<capa|heroi|logo>: serve a arte da Steam.
// Ordem: cache local da Steam (rápido, offline, inclui jogos novos cujas URLs da CDN têm hash) → CDN → header.jpg.
import { net, protocol } from 'electron'
import { readdir } from 'fs/promises'
import { isAbsolute, join, relative, resolve } from 'path'
import { pathToFileURL } from 'url'
import { existe, lerRegistro } from './lojas/util'
import { fetchComTimeout } from './rede'
import { pastaCapas } from './capas'
import { pastaGravacoes } from './obs'

const ARQUIVOS = { capa: 'library_600x900.jpg', heroi: 'library_hero.jpg', logo: 'logo.png' } as const
type Tipo = keyof typeof ARQUIVOS

export function registrarEsquemaArte(): void {
  protocol.registerSchemesAsPrivileged([{ scheme: 'zarte', privileges: { standard: true, secure: true, supportFetchAPI: true } }])
}

let pastaCache: string | null = null
/** Só memoriza a pasta quando ela existe: "não achei" pode ser Steam ainda não instalada/lida, e tenta de novo depois. */
async function cacheSteam(): Promise<string | null> {
  if (pastaCache) return pastaCache
  let reg: string | undefined
  try {
    reg = (await lerRegistro('HKCU\\Software\\Valve\\Steam')).values().next().value?.['steampath']
  } catch {
    /* registro lento/indisponível: usa o caminho padrão */
  }
  const base = reg ? reg.replace(/\//g, '\\') : 'C:\\Program Files (x86)\\Steam'
  const p = join(base, 'appcache', 'librarycache')
  if (await existe(p)) pastaCache = p
  return pastaCache
}

async function arquivoLocal(appId: string, tipo: Tipo): Promise<string | null> {
  const cache = await cacheSteam()
  if (!cache) return null
  const pasta = join(cache, appId)
  const direto = join(pasta, ARQUIVOS[tipo])
  if (await existe(direto)) return direto
  try {
    for (const sub of await readdir(pasta, { withFileTypes: true })) {
      if (!sub.isDirectory()) continue
      const f = join(pasta, sub.name, ARQUIVOS[tipo])
      if (await existe(f)) return f
    }
  } catch {
    /* sem pasta no cache */
  }
  return null
}

export { pastaCapas }

const CDN = 'https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps'

/** Nome de arquivo de capa aceito (decodifica o %xx): sem pastas, sem "." / "..", só letras, números, _ . -. null = recusado. Puro. */
export function nomeArquivoCapa(caminho: string): string | null {
  let nome: string
  try {
    nome = decodeURIComponent(caminho.replace(/^\/+/, ''))
  } catch {
    return null
  }
  if (!/^[\w.-]+$/.test(nome) || /^\.+$/.test(nome)) return null
  return nome
}

const DIA_S = 86400
/** Reembrulha a resposta com Cache-Control (a interface não pede a mesma capa toda hora). */
function comCache(r: Response, segundos = DIA_S): Response {
  const h = new Headers(r.headers)
  h.set('Cache-Control', `max-age=${segundos}`)
  return new Response(r.body, { status: r.status, statusText: r.statusText, headers: h })
}
const semArte = (): Response => new Response(null, { status: 404, headers: { 'Cache-Control': 'max-age=300' } })

// Resultado já resolvido por appId/tipo (inclusive "não tem"), para não varrer pastas/rede a cada pedido.
type Resolvido = { tipo: 'local'; arquivo: string } | { tipo: 'cdn'; url: string } | { tipo: 'nada' }
const memo = new Map<string, { r: Resolvido; ate: number }>()
const TTL_MEMO = { local: 10 * 60_000, cdn: 60 * 60_000, nada: 5 * 60_000 }
const MAX_MEMO = 2000

function lembrar(chave: string, r: Resolvido): void {
  if (memo.size >= MAX_MEMO) memo.clear()
  memo.set(chave, { r, ate: Date.now() + TTL_MEMO[r.tipo] })
}

async function servirResolvido(r: Resolvido): Promise<Response | null> {
  if (r.tipo === 'nada') return semArte()
  try {
    const resp = r.tipo === 'local' ? await net.fetch(pathToFileURL(r.arquivo).toString()) : await fetchComTimeout(r.url, {}, 15_000, (u, i) => net.fetch(u, i))
    return resp.ok ? comCache(resp) : null
  } catch {
    return null
  }
}

/** GET na CDN: a resposta boa (com o corpo) volta direto. null = não existe (404/403); lança em erro passageiro (429/5xx/rede). */
async function pegarNaCdn(url: string): Promise<Response | null> {
  const r = await fetchComTimeout(url, {}, 15_000, (u, i) => net.fetch(u, i))
  if (r.ok) return r
  if (r.status === 404 || r.status === 403) return null
  throw new Error(`CDN ${r.status}`)
}

export function registrarProtocoloArte(): void {
  protocol.handle('zarte', async (req) => {
    const u = new URL(req.url)
    if (u.hostname === 'arquivo') {
      const nome = nomeArquivoCapa(u.pathname)
      if (!nome) return new Response(null, { status: 400 })
      try {
        return comCache(await net.fetch(pathToFileURL(join(pastaCapas(), nome)).toString()))
      } catch {
        return new Response(null, { status: 404 })
      }
    }
    if (u.hostname === 'gravacao') {
      // zarte://gravacao/<caminho relativo url-encoded>: só arquivos dentro de Vídeos\Zenith
      let rel: string
      try {
        rel = decodeURIComponent(u.pathname.replace(/^\/+/, ''))
      } catch {
        return new Response(null, { status: 400 })
      }
      const base = resolve(pastaGravacoes())
      const alvo = resolve(base, rel)
      const r = relative(base, alvo)
      if (!rel || !r || r.startsWith('..') || isAbsolute(r)) return new Response(null, { status: 403 })
      try {
        return await net.fetch(pathToFileURL(alvo).toString())
      } catch {
        return new Response(null, { status: 404 })
      }
    }
    const [appId, tipoTxt] = u.pathname.replace(/^\/+/, '').split('/')
    const tipo = (tipoTxt in ARQUIVOS ? tipoTxt : 'capa') as Tipo
    if (!/^\d+$/.test(appId ?? '')) return new Response(null, { status: 400 })
    const chave = `${appId}/${tipo}`
    const m = memo.get(chave)
    if (m && m.ate > Date.now()) {
      const r = await servirResolvido(m.r)
      if (r) return r
      memo.delete(chave) // o arquivo/URL de antes não serve mais: resolve de novo
    }
    const local = await arquivoLocal(appId, tipo)
    if (local) {
      lembrar(chave, { tipo: 'local', arquivo: local })
      const r = await servirResolvido({ tipo: 'local', arquivo: local })
      if (r) return r
    }
    try {
      const principal = `${CDN}/${appId}/${ARQUIVOS[tipo]}`
      let resp = await pegarNaCdn(principal)
      let url = principal
      // jogos sem arte de biblioteca: a imagem de cabeçalho da loja (horizontal; a capa recorta o centro)
      if (!resp && tipo !== 'logo') {
        url = `${CDN}/${appId}/header.jpg`
        resp = await pegarNaCdn(url)
      }
      if (!resp) {
        lembrar(chave, { tipo: 'nada' }) // 404 de verdade: vale por alguns minutos
        return semArte()
      }
      lembrar(chave, { tipo: 'cdn', url })
      return comCache(resp)
    } catch {
      return semArte() // sem internet / 429 / 5xx: não memoriza, tenta de novo no próximo pedido
    }
  })
}
