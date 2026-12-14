// Regras puras do vigia (testáveis sem Electron).

/** Passou tempo demais desde o último batimento? (PC suspenso, travada longa): a sessão não pode "esticar" por cima do buraco. */
export function houveLacuna(ultimaBatida: number | null, agora: number, intervaloMs: number): boolean {
  return ultimaBatida != null && agora - ultimaBatida > 3 * intervaloMs
}

/** Intervalo entre gravações em disco enquanto há sessão ativa (o batimento de 5 s só mexe na memória). */
export const SALVAR_SESSAO_MS = 60_000

export function devoSalvarSessao(ultimoSalvar: number, agora: number): boolean {
  return agora - ultimoSalvar >= SALVAR_SESSAO_MS
}
