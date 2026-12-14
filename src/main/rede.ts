// Rede com prazo: toda requisição das lojas/artes passa por aqui para nunca ficar pendurada.
export const TIMEOUT_REDE_MS = 15_000

type Fetcher = (url: string, init?: RequestInit) => Promise<Response>

/** fetch com AbortController (padrão 15 s). `impl` troca o fetch (ex.: net.fetch do Electron). */
export async function fetchComTimeout(url: string, init: RequestInit = {}, ms = TIMEOUT_REDE_MS, impl?: Fetcher): Promise<Response> {
  const ctl = new AbortController()
  const timer = setTimeout(() => ctl.abort(), ms)
  timer.unref?.()
  try {
    // O timer segue valendo depois dos cabeçalhos: ler o corpo também tem o mesmo prazo (abortar uma resposta pronta não faz nada).
    return await (impl ?? ((u, i) => globalThis.fetch(u, i)))(url, { ...init, signal: ctl.signal })
  } catch (e) {
    clearTimeout(timer)
    throw e
  }
}

/** Roda `f` sobre os itens com no máximo `n` ao mesmo tempo. */
export async function emLotes<T>(itens: T[], n: number, f: (x: T) => Promise<void>): Promise<void> {
  let i = 0
  await Promise.all(
    Array.from({ length: Math.min(n, itens.length) }, async () => {
      while (i < itens.length) await f(itens[i++])
    })
  )
}
