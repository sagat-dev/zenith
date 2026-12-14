// Decide se um jogo clássico do Xbox (1º Xbox / 360) existe de verdade para PC, pelo displaycatalog PÚBLICO da Microsoft
// (sem login, sem tokens). O titlehub marca "PC" em vários desses jogos sem haver pacote para PC.
// Achados em 2026-12-13 (requisições reais):
//  - products/lookup?alternateId=XboxTitleId&value=<titleId DECIMAL> funciona (hex não). Mas o titleId do titlehub dos clássicos
//    nem sempre é o do catálogo (MX Unleashed: titlehub 893913058; catálogo 912425314), então cai na busca por nome
//    (storeedgefd .../pages/searchResults) + products?bigIds=<ProductId>.
//  - MX Unleashed (C3BGK0R0KP38), Conker: Live and Reloaded (BVFB8CBS75R6) e BLiNX (BRG51C5MWFSG): todos têm pacote MSIXVC com
//    PlatformName Windows.Desktop (família Xbox360BackwardCompatibil.*) e disponibilidade Windows.Desktop.
import { ajuste, executar } from '../banco'
import { fetchComTimeout } from '../rede'

const CAT = 'https://displaycatalog.mp.microsoft.com/v7.0'
const BUSCA = 'https://storeedgefd.dsx.mp.microsoft.com/v9.0/pages/searchResults'

export interface ProdutoPc {
  pc: boolean
  productId?: string
}

/** O produto do displaycatalog tem pacote (ou disponibilidade) para Windows.Desktop? */
export function produtoParaPc(produto: any): boolean {
  for (const d of Array.isArray(produto?.DisplaySkuAvailabilities) ? produto.DisplaySkuAvailabilities : []) {
    const pacotes = d?.Sku?.Properties?.Packages
    for (const k of Array.isArray(pacotes) ? pacotes : []) {
      if ((k?.PlatformDependencies ?? []).some((p: any) => p?.PlatformName === 'Windows.Desktop')) return true
    }
  }
  return false
}

const normalizar = (s: string): string =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()

/** Pares {ProductId, Title} da resposta de busca da loja (percorre o JSON, o formato é aninhado e instável). */
export function produtosDaBusca(json: unknown): { id: string; titulo: string }[] {
  const out: { id: string; titulo: string }[] = []
  const ver = (o: any): void => {
    if (Array.isArray(o)) o.forEach(ver)
    else if (o && typeof o === 'object') {
      if (typeof o.ProductId === 'string' && typeof o.Title === 'string' && /^[0-9A-Z]{12}$/i.test(o.ProductId)) out.push({ id: o.ProductId.toUpperCase(), titulo: o.Title })
      Object.values(o).forEach(ver)
    }
  }
  ver(json)
  return out
}

async function pegar(url: string): Promise<any | null> {
  const r = await fetchComTimeout(url)
  if (!r.ok) throw new Error(`displaycatalog ${r.status}`)
  return r.json()
}

export const TTL_NEGATIVO_MS = 7 * 24 * 3600 * 1000
const QS = 'market=BR&languages=pt-br&fieldsTemplate=details'

/** Consulta a Microsoft. Lança erro se a rede falhar (para não gravar cache errado). */
export async function consultarProdutoPc(titleId: string, nome: string): Promise<ProdutoPc> {
  let produto: any = null
  if (/^\d+$/.test(titleId)) {
    const j = await pegar(`${CAT}/products/lookup?alternateId=XboxTitleId&value=${titleId}&${QS}`)
    produto = j?.Products?.[0] ?? null
  }
  if (!produto && nome) {
    const b = await pegar(`${BUSCA}?market=BR&locale=pt-BR&deviceFamily=Windows.Desktop&query=${encodeURIComponent(nome)}`)
    const alvo = normalizar(nome)
    const achado = produtosDaBusca(b).find((p) => normalizar(p.titulo) === alvo)
    if (achado) {
      const j = await pegar(`${CAT}/products?bigIds=${achado.id}&${QS}`)
      produto = j?.Products?.[0] ?? null
    }
  }
  if (!produto) return { pc: false }
  const pid = String(produto.ProductId ?? '')
  return { pc: produtoParaPc(produto), productId: /^[0-9A-Z]{12}$/i.test(pid) ? pid.toUpperCase() : undefined }
}

/** true/false = a Microsoft oferece (ou não) o jogo para PC; null = não deu para saber (rede). Cache `xbox:pc:<titleId>`. */
export async function jogavelNoPc(titleId: string, nome = ''): Promise<boolean | null> {
  const chave = `xbox:pc:${titleId}`
  const c = ajuste(chave)
  if (c === '1') return true
  // "não tem para PC" vale por 7 dias (a Microsoft pode lançar a versão de PC depois); sem data (cache antigo) vale como novo.
  if (c === '0') {
    const em = Number(ajuste(`xbox:pc_em:${titleId}`))
    if (!em || Date.now() - em < TTL_NEGATIVO_MS) return false
  }
  try {
    const r = await consultarProdutoPc(titleId, nome)
    executar('INSERT OR REPLACE INTO ajustes (chave, valor) VALUES (?, ?)', [chave, r.pc ? '1' : '0'])
    if (!r.pc) executar('INSERT OR REPLACE INTO ajustes (chave, valor) VALUES (?, ?)', [`xbox:pc_em:${titleId}`, String(Date.now())])
    if (r.pc && r.productId) executar('INSERT OR REPLACE INTO ajustes (chave, valor) VALUES (?, ?)', [`xbox:productid:${titleId}`, r.productId])
    return r.pc
  } catch {
    return null
  }
}
