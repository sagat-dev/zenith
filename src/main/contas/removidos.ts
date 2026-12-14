// Jogos que saíram da conta: depois de um sync COMPLETO e bem-sucedido de uma loja, quem não veio deixa de ser "possuído".
import { apagarJogos, consultar, executar } from '../banco'
import { registrar } from '../log'

/** Decide quais jogos possuídos (antes) devem deixar de ser possuídos, dado o que a loja devolveu (vistos). Puro. */
export function decidirRemovidos(possuidosAntes: string[], vistos: Set<string>): { remover: string[]; ignorado?: string } {
  // Lista vazia costuma ser perfil privado/erro de API: nunca tratar como "perdi tudo".
  if (vistos.size === 0) return { remover: [], ignorado: 'a loja devolveu lista vazia' }
  const remover = possuidosAntes.filter((id) => !vistos.has(id))
  if (possuidosAntes.length >= 10 && remover.length > possuidosAntes.length / 2) {
    return { remover: [], ignorado: `queda suspeita (${remover.length} de ${possuidosAntes.length})` }
  }
  return { remover }
}

/** Marca possuido=0 para quem a loja não devolveu; apaga as linhas "fantasma" (sem instalação, sessão, nota nem escolha dele). */
export function marcarNaoPossuidos(loja: string, vistos: Set<string>): { desmarcados: number; apagados: number } {
  const antes = consultar<{ id: string }>('SELECT id FROM jogos WHERE loja = ? AND possuido = 1', [loja]).map((r) => r.id)
  const { remover, ignorado } = decidirRemovidos(antes, vistos)
  if (ignorado) {
    registrar(`${loja}: não marquei jogos como removidos da conta (${ignorado})`)
    return { desmarcados: 0, apagados: 0 }
  }
  let apagados = 0
  for (const id of remover) {
    executar('UPDATE jogos SET possuido = 0 WHERE id = ?', [id])
    const fantasma = consultar<{ n: number }>(
      `SELECT COUNT(*) AS n FROM jogos j
       WHERE j.id = ? AND COALESCE(j.instalado, 0) = 0 AND j.manual = 0 AND j.oculto = 0 AND j.nota IS NULL AND j.status = 'backlog'
         AND NOT EXISTS (SELECT 1 FROM sessoes s WHERE s.jogo_id = j.id)
         AND NOT EXISTS (SELECT 1 FROM notas n WHERE n.jogo_id = j.id)
         AND NOT EXISTS (SELECT 1 FROM ajustes a WHERE a.chave = 'nome_editado:' || j.id)
         AND j.capa_propria IS NULL`,
      [id]
    )[0]?.n
    if (fantasma) {
      apagarJogos([id])
      apagados++
    }
  }
  return { desmarcados: remover.length, apagados }
}
