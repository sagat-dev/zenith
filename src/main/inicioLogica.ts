// Lógica pura do "abrir com o Windows" (sem electron, para testar).

/** Extrai o dado da linha `    Zenith    REG_SZ    <dado>` da saída do `reg query`. */
export function extrairValorReg(saida: string): string | null {
  const m = /^\s*Zenith\s+REG_\w+\s+(.*?)\s*$/im.exec(saida)
  return m && m[1] ? m[1] : null
}

/** Caminho do exe dentro do valor da chave Run (com ou sem aspas). */
export function exeDoValor(valor: string): string {
  const v = valor.trim()
  if (v.startsWith('"')) {
    const fim = v.indexOf('"', 1)
    return fim > 0 ? v.slice(1, fim) : v.slice(1)
  }
  const i = v.search(/\.exe\b/i)
  return i >= 0 ? v.slice(0, i + 4) : v
}

/** Decisão pura: regravar só se o valor existe, o exe é outro e não é build portátil. */
export function precisaRegravar(valorAtual: string | null, execPath: string, portatil: boolean): boolean {
  if (portatil || !valorAtual) return false
  return exeDoValor(valorAtual).toLowerCase() !== execPath.replace(/"/g, '').toLowerCase()
}
