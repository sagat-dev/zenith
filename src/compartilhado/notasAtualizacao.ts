/**
 * As notas da release chegam como HTML do GitHub. Pega só os itens de lista das seções "Novidades", "Melhorias" e
 * "Correções" (a parte de downloads/SmartScreen não interessa a quem já tem o app), em texto puro, no máximo 8.
 */
export function itensDasNotas(notas: unknown): string[] {
  const html = typeof notas === 'string' ? notas : Array.isArray(notas) ? notas.map((n) => (n as { note?: string })?.note ?? '').join('\n') : ''
  if (!html) return []
  const secoes = html.split(/<h[1-6][^>]*>/i)
  const uteis = secoes.filter((s) => /^\s*(novidades|melhorias|corre[çc][õo]es)/i.test(s.replace(/<[^>]+>/g, '')))
  const fonte = (uteis.length ? uteis : secoes).join('\n')
  const itens = [...fonte.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/gi)].map((m) =>
    m[1]
      .replace(/<[^>]+>/g, '')
      .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'")
      .replace(/\s+/g, ' ')
      .trim()
  )
  return itens.filter(Boolean).slice(0, 8)
}
