// Arte para jogos fora da Steam: procura o mesmo jogo na loja da Steam pelo nome e usa o appid só para a capa.
// Só manda o NOME do jogo para a busca pública da Steam (nada pessoal).
import { net } from 'electron'
import { consultar, executar } from './banco'
import { emLotes, fetchComTimeout } from './rede'

const buscar = (url: string): Promise<Response> => fetchComTimeout(url, {}, 15_000, (u, i) => net.fetch(u, i))

/** Só 200 e 404 são respostas definitivas (404 = a loja não tem). 429/5xx/outros lançam, e quem chama NÃO grava "buscado". */
function definitiva(r: Response): boolean {
  if (r.ok) return true
  if (r.status === 404) return false
  throw new Error(`a loja respondeu ${r.status}`)
}

function normalizar(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[™®©:'’\-–—.,!?()]/g, ' ')
    .replace(/\b(the|edition|definitive|complete|remastered|for windows|launcher)\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function parecido(a: string, b: string): boolean {
  const na = normalizar(a)
  const nb = normalizar(b)
  // Só nome igual: "Minecraft" não pode pegar a capa de "Minecraft Dungeons".
  return na === nb
}

export async function buscarAppId(nome: string): Promise<number | null> {
  const url = `https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(nome)}&l=english&cc=US`
  const r = await buscar(url)
  if (!definitiva(r)) return null
  const dados = (await r.json()) as { items?: { id: number; name: string; type: string }[] }
  const achado = dados.items?.find((i) => i.type === 'app' && parecido(i.name, nome))
  return achado?.id ?? null
}

/** GOG: o banco público do Galaxy (gamesdb) tem a capa vertical e o fundo de cada jogo. */
async function arteGog(productId: string): Promise<{ capa: string | null; heroi: string | null }> {
  const r = await buscar(`https://gamesdb.gog.com/platforms/gog/external_releases/${encodeURIComponent(productId)}`)
  if (!definitiva(r)) return { capa: null, heroi: null }
  const d = (await r.json()) as { game?: Record<string, { url_format?: string } | undefined> }
  const url = (k: string) => d.game?.[k]?.url_format?.replace('{formatter}', '').replace('{ext}', 'jpg') ?? null
  return { capa: url('vertical_cover'), heroi: url('background') ?? url('cover') }
}

/** Xbox/Microsoft Store: catálogo público pela família do pacote (Poster = capa vertical, SuperHeroArt = arte larga). */
const PFN_MINECRAFT_JAVA = 'Microsoft.4297127D64EC6_8wekyb3d8bbwe' // instâncias do Modrinth usam a arte do Minecraft
async function arteXbox(pfn: string): Promise<{ capa: string | null; heroi: string | null }> {
  const r = await buscar(
    `https://displaycatalog.mp.microsoft.com/v7.0/products/lookup?alternateId=PackageFamilyName&value=${encodeURIComponent(pfn)}&market=BR&languages=pt-br&fieldsTemplate=details`
  )
  if (!definitiva(r)) return { capa: null, heroi: null }
  const d = (await r.json()) as { Products?: { LocalizedProperties?: { Images?: { ImagePurpose: string; Uri: string; Width: number }[] }[] }[] }
  const imgs = d.Products?.[0]?.LocalizedProperties?.[0]?.Images ?? []
  const url = (prop: string) => {
    const i = imgs.filter((x) => x.ImagePurpose === prop).sort((a, b) => b.Width - a.Width)[0]
    return i ? (i.Uri.startsWith('//') ? 'https:' + i.Uri : i.Uri) : null
  }
  return { capa: url('Poster') ?? url('BoxArt'), heroi: url('SuperHeroArt') ?? url('TitledHeroArt') }
}

/** Busca arte para quem ainda não tem. Devolve quantos ganharam arte. */
export async function resolverArtes(): Promise<number> {
  let achados = 0
  // 1) arte da própria loja (GOG); a da Epic já vem do catálogo na sincronização
  const gog = consultar<{ id: string; id_loja: string }>(
    "SELECT id, id_loja FROM jogos WHERE loja = 'gog' AND capa_url IS NULL AND arte_loja_buscada = 0"
  )
  await emLotes(gog, 6, async (j) => {
    try {
      const a = await arteGog(j.id_loja)
      executar('UPDATE jogos SET capa_url = ?, heroi_url = COALESCE(heroi_url, ?), arte_loja_buscada = 1 WHERE id = ?', [a.capa, a.heroi, j.id])
      if (a.capa) achados++
    } catch {
      /* sem internet: tenta de novo depois */
    }
  })
  const ms = consultar<{ id: string; id_loja: string; loja: string }>(
    "SELECT id, id_loja, loja FROM jogos WHERE loja IN ('xbox', 'modrinth') AND capa_url IS NULL AND arte_loja_buscada = 0"
  )
  await emLotes(ms, 4, async (j) => {
    try {
      const a = await arteXbox(j.loja === 'modrinth' ? PFN_MINECRAFT_JAVA : j.id_loja)
      executar('UPDATE jogos SET capa_url = ?, heroi_url = COALESCE(heroi_url, ?), arte_loja_buscada = 1 WHERE id = ?', [a.capa, a.heroi, j.id])
      if (a.capa) achados++
    } catch {
      /* sem internet */
    }
  })
  // 2) o resto procura o mesmo nome na loja da Steam (só quem ainda não tem capa nenhuma)
  const pendentes = consultar<{ id: string; nome: string; loja: string }>(
    "SELECT id, nome, loja FROM jogos WHERE steam_app_id IS NULL AND arte_app_id IS NULL AND arte_buscada = 0 AND loja != 'steam' AND capa_url IS NULL"
  )
  for (const j of pendentes) {
    try {
      const id = j.loja === 'modrinth' ? null : await buscarAppId(j.nome)
      executar('UPDATE jogos SET arte_app_id = ?, arte_buscada = 1 WHERE id = ?', [id, j.id])
      if (id) achados++
    } catch {
      /* sem internet: tenta de novo na próxima atualização */
    }
  }
  return achados
}
