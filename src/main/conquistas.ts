// Consultas de conquistas para a interface (dados gravados pelos clientes das lojas em contas/).
import { consultar } from './banco'
import type { ConquistaUI, ResumoConquistas } from '../compartilhado/tipos'

const CAMPOS = `c.jogo_id AS jogoId, c.plataforma, c.api_nome AS apiNome, c.nome, c.descricao, c.icone, c.icone_cinza AS iconeCinza,
  c.oculta, c.desbloqueada_em AS desbloqueadaEm, c.pct`

function limpar<T extends Record<string, any>>(l: T): T {
  const r: any = { ...l, oculta: !!l.oculta }
  for (const k of Object.keys(r)) if (r[k] === null) delete r[k]
  return r
}

export function conquistasDoJogo(jogoId: string): ConquistaUI[] {
  return consultar<any>(
    `SELECT ${CAMPOS} FROM conquistas c WHERE c.jogo_id = ?
     ORDER BY (c.desbloqueada_em IS NULL), c.desbloqueada_em DESC, c.pct DESC`,
    [jogoId]
  ).map(limpar)
}

export function resumoConquistas(): ResumoConquistas {
  const tot = consultar<{ feitas: number; total: number }>(
    'SELECT COALESCE(SUM(conq_feitas), 0) AS feitas, COALESCE(SUM(conq_total), 0) AS total FROM jogos WHERE oculto = 0'
  )[0]
  const jogos100 = consultar<{ id: string; nome: string }>(
    'SELECT id, nome FROM jogos WHERE conq_total > 0 AND conq_feitas = conq_total AND oculto = 0 ORDER BY nome'
  )
  const maisRara = consultar<any>(
    `SELECT ${CAMPOS}, j.nome AS jogoNome FROM conquistas c JOIN jogos j ON j.id = c.jogo_id
     WHERE c.desbloqueada_em IS NOT NULL AND c.pct IS NOT NULL ORDER BY c.pct ASC LIMIT 1`
  ).map(limpar)[0]
  const recentes = consultar<any>(
    `SELECT ${CAMPOS}, j.nome AS jogoNome FROM conquistas c JOIN jogos j ON j.id = c.jogo_id
     WHERE c.desbloqueada_em IS NOT NULL ORDER BY c.desbloqueada_em DESC LIMIT 14`
  ).map(limpar)
  return { feitas: tot.feitas, total: tot.total, jogos100, maisRara, recentes }
}
