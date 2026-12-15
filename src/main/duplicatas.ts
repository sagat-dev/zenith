// Duplicatas entre o que o detector local acha e o que a conta traz:
//   Epic: epic:pasta-<pasta> (registro) x epic:<appName> (biblioteca da conta)
//   Xbox: xbox:title-<titleId> (histórico da conta) x xbox:<pfn> (app instalado)
// Junta pelo nome normalizado, levando sessões, notas, conquistas e escolhas dele para a linha que fica.
import { apagarJogos, consultar, executar } from './banco'
import { registrar } from './log'

export interface LinhaDup {
  id: string
  loja: string
  id_loja: string
  nome: string
  instalado: number
}

/** minúsculas, sem acento, só letras e números ("Red Dead Redemption 2™" = "red dead redemption 2"). */
export const chaveNome = (n: string): string =>
  (n ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '')

const PREFIXO: Record<string, string> = { epic: 'pasta-', xbox: 'title-' }

/** Pares {manter, remover}. Puro. Só junta quando há UM candidato real por linha sintética (na dúvida, não mexe). */
export function acharDuplicatas(linhas: LinhaDup[]): { manter: string; remover: string }[] {
  const pares: { manter: string; remover: string }[] = []
  const usados = new Set<string>()
  for (const loja of Object.keys(PREFIXO)) {
    const prefixo = PREFIXO[loja]
    const daLoja = linhas.filter((l) => l.loja === loja)
    const sinteticas = daLoja.filter((l) => l.id_loja.startsWith(prefixo))
    const reais = daLoja.filter((l) => !l.id_loja.startsWith(prefixo))
    for (const s of sinteticas) {
      const chaves = new Set([chaveNome(s.nome)])
      if (loja === 'epic') chaves.add(chaveNome(s.id_loja.slice(prefixo.length))) // o nome da pasta do jogo
      chaves.delete('')
      const cands = reais.filter((r) => !usados.has(r.id) && chaves.has(chaveNome(r.nome)))
      if (cands.length !== 1) continue
      const r = cands[0]
      usados.add(r.id)
      // Quem está instalado fica (é o que o detector local reencontra a cada ciclo); empate: a linha real da loja.
      const manterSintetica = !!s.instalado && !r.instalado
      pares.push(manterSintetica ? { manter: s.id, remover: r.id } : { manter: r.id, remover: s.id })
    }
  }
  return pares
}

type Linha = Record<string, any>

/** Leva tudo da linha `remover` para `manter` e apaga a `remover`. */
export function mesclarJogos(manter: string, remover: string): void {
  const k = consultar<Linha>('SELECT * FROM jogos WHERE id = ?', [manter])[0]
  const r = consultar<Linha>('SELECT * FROM jogos WHERE id = ?', [remover])[0]
  if (!k || !r) return
  executar('BEGIN')
  try {
    executar('UPDATE sessoes SET jogo_id = ? WHERE jogo_id = ?', [manter, remover])
    executar('UPDATE notas SET jogo_id = ? WHERE jogo_id = ?', [manter, remover])
    executar('UPDATE OR IGNORE conquistas SET jogo_id = ? WHERE jogo_id = ?', [manter, remover])
    executar('UPDATE OR IGNORE checklist_steam SET jogo_id = ? WHERE jogo_id = ?', [manter, remover])
    // ligações da conta Xbox (titleId e resumo remoto) acompanham o jogo
    for (const prefixo of ['xbox:titleid:', 'xbox:remoto:', 'nome_editado:']) {
      const v = consultar<{ valor: string }>('SELECT valor FROM ajustes WHERE chave = ?', [prefixo + remover])[0]?.valor
      if (v != null) executar('INSERT OR REPLACE INTO ajustes (chave, valor) VALUES (?, ?)', [prefixo + manter, v])
    }
    const temConq = k.conquistas_sinc_em != null || r.conquistas_sinc_em == null
    const c = temConq ? k : r
    executar(
      `UPDATE jogos SET
         possuido = ?, instalar = COALESCE(instalar, ?), desinstalar = COALESCE(desinstalar, ?), lancar = COALESCE(lancar, ?),
         capa_url = COALESCE(capa_url, ?), heroi_url = COALESCE(heroi_url, ?), capa_propria = COALESCE(capa_propria, ?),
         steam_app_id = COALESCE(steam_app_id, ?), arte_app_id = COALESCE(arte_app_id, ?),
         minutos_loja = MAX(COALESCE(minutos_loja, 0), COALESCE(?, 0)),
         ultima_vez = MAX(COALESCE(ultima_vez, 0), COALESCE(?, 0)),
         status = CASE WHEN status = 'backlog' THEN ? ELSE status END,
         nota = COALESCE(nota, ?), oculto = MAX(oculto, ?), criado_em = MIN(criado_em, ?),
         tem_conquistas = ?, conq_total = ?, conq_feitas = ?, conquistas_sinc_em = ?
       WHERE id = ?`,
      [
        Math.max(k.possuido ?? 0, r.possuido ?? 0), r.instalar ?? null, r.desinstalar ?? null, r.lancar ?? null,
        r.capa_url ?? null, r.heroi_url ?? null, r.capa_propria ?? null,
        r.steam_app_id ?? null, r.arte_app_id ?? null,
        r.minutos_loja ?? null, r.ultima_vez ?? null,
        r.status ?? 'backlog', r.nota ?? null, r.oculto ?? 0, r.criado_em ?? Date.now(),
        c.tem_conquistas ?? null, c.conq_total ?? null, c.conq_feitas ?? null, c.conquistas_sinc_em ?? null,
        manter
      ]
    )
    apagarJogos([remover]) // o que sobrou dele (conquistas repetidas etc.)
    executar('COMMIT')
  } catch (e) {
    try {
      executar('ROLLBACK')
    } catch { /* sem transação */ }
    throw e
  }
}

/** Procura e junta as duplicatas Epic/Xbox. Devolve quantas juntou. */
export function reconciliarDuplicatas(): number {
  const linhas = consultar<LinhaDup>("SELECT id, loja, id_loja, nome, instalado FROM jogos WHERE loja IN ('epic', 'xbox')")
  let n = 0
  for (const p of acharDuplicatas(linhas)) {
    try {
      mesclarJogos(p.manter, p.remover)
      registrar(`duplicata junta: ${p.remover} -> ${p.manter}`)
      n++
    } catch (e) {
      registrar('duplicata: falhou ao juntar', p.remover, p.manter, (e as Error).message)
    }
  }
  return n
}
