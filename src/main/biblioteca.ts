// Biblioteca: junta o que os detectores acham no banco, sem perder o que o usuário definiu (status, nota, oculto).
import { createHash } from 'crypto'
import { basename, dirname } from 'path'
import { apagarJogos, consultar, definirAjuste, executar } from './banco'
import { apagarArquivoCapa } from './capas'
import { registrar } from './log'
import type { Detector, JogoDetectado } from './lojas/tipos'
import { detectorSteam } from './lojas/steam'
import { detectorEpic } from './lojas/epic'
import { detectorGog } from './lojas/gog'
import { detectorXbox } from './lojas/xbox'
import { detectorEa } from './lojas/ea'
import { detectorUbisoft } from './lojas/ubisoft'
import { detectorRockstar } from './lojas/rockstar'
import { detectorModrinth } from './lojas/modrinth'
import { reconciliarDuplicatas } from './duplicatas'
import type { JogoUI, Loja, ResumoAtualizacao, Status } from '../compartilhado/tipos'

export const DETECTORES: Detector[] = [
  detectorSteam, detectorEpic, detectorGog, detectorXbox, detectorEa, detectorUbisoft, detectorRockstar, detectorModrinth
]

/** Programas da Steam que não são jogos e ficam abertos o tempo todo: entram ocultos (senão o vigia contaria horas). */
const FERRAMENTAS = new Set(['steam:431960' /* Wallpaper Engine */, 'steam:993090' /* Lossless Scaling */])

/** Grava um jogo detectado. Só altera a linha (e só devolve 1) se algo mudou de verdade: sem reescrever tudo a cada ciclo. */
function gravar(j: JogoDetectado, agora: number): number {
  return executar(
    `INSERT INTO jogos (id, loja, id_loja, nome, instalado, pasta, exe, lancar, steam_app_id, tamanho, ultima_vez, minutos_loja, visto_em, criado_em, oculto, instalar, desinstalar)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       nome = CASE WHEN jogos.manual = 1 THEN jogos.nome ELSE excluded.nome END,
       instalar = COALESCE(jogos.instalar, excluded.instalar),
       desinstalar = excluded.desinstalar,
       instalado = excluded.instalado, pasta = excluded.pasta, exe = excluded.exe, lancar = excluded.lancar,
       steam_app_id = COALESCE(excluded.steam_app_id, jogos.steam_app_id),
       tamanho = excluded.tamanho,
       ultima_vez = MAX(COALESCE(excluded.ultima_vez, 0), COALESCE(jogos.ultima_vez, 0)),
       minutos_loja = COALESCE(excluded.minutos_loja, jogos.minutos_loja),
       visto_em = excluded.visto_em
     WHERE jogos.instalado IS NOT excluded.instalado OR jogos.pasta IS NOT excluded.pasta OR jogos.exe IS NOT excluded.exe
        OR jogos.lancar IS NOT excluded.lancar OR jogos.tamanho IS NOT excluded.tamanho
        OR (jogos.manual = 0 AND jogos.nome IS NOT excluded.nome)
        OR (jogos.instalar IS NULL AND excluded.instalar IS NOT NULL)
        OR jogos.desinstalar IS NOT excluded.desinstalar
        OR (excluded.steam_app_id IS NOT NULL AND jogos.steam_app_id IS NOT excluded.steam_app_id)
        OR (excluded.ultima_vez IS NOT NULL AND excluded.ultima_vez > COALESCE(jogos.ultima_vez, 0))
        OR (excluded.minutos_loja IS NOT NULL AND jogos.minutos_loja IS NOT excluded.minutos_loja)`,
    [
      j.id, j.loja, j.idNaLoja, j.nome, j.instalado ? 1 : 0, j.pasta ?? null, j.exe ?? null,
      j.lancar ? JSON.stringify(j.lancar) : null, j.steamAppId ?? null, j.tamanho ?? null,
      j.ultimaVez ?? null, j.minutosLoja ?? null, agora, agora, FERRAMENTAS.has(j.id) ? 1 : 0,
      j.loja === 'steam' ? JSON.stringify({ tipo: 'uri', uri: `steam://install/${j.idNaLoja}` }) : null,
      j.desinstalar ? JSON.stringify(j.desinstalar) : null
    ]
  )
}

// ---------------------------------------------------------------- 2ª confirmação de "tudo desinstalado"

/** Lojas que, no ciclo anterior, vieram com 0 jogos tendo N>0: só no 2º ciclo seguido o "0" vale. */
const zeroPendente = new Set<string>()

/**
 * Decide o que fazer com os jogos instalados de uma loja que não apareceram agora.
 * - 'aplicar': marca como não instalados.
 * - 'aguardar': a loja tinha instalados e veio vazia pela 1ª vez (pode ser falha momentânea): espera o próximo ciclo.
 */
export function decidirDesinstalacao(instaladosAntes: number, detectadosAgora: number, zeroJaPendente: boolean): 'aplicar' | 'aguardar' {
  if (detectadosAgora === 0 && instaladosAntes > 0 && !zeroJaPendente) return 'aguardar'
  return 'aplicar'
}

/** Só para testes. */
export function __limparPendencias(): void {
  zeroPendente.clear()
  ultimaCara.clear()
}

// ---------------------------------------------------------------- detecção barata x cara

/** Os que leem só arquivos (baratos). Xbox (Get-AppxPackage) e os de registro (reg /s) são caros. */
const BARATOS = new Set(['steam', 'epic', 'modrinth'])
const ultimaCara = new Map<string, number>()

export interface OpcoesAtualizacao {
  /** Só `BARATOS` rodam sempre; os caros só se a última rodada deles foi há mais que `intervaloCarosMs`. */
  leve?: boolean
  intervaloCarosMs?: number
  /** devolve true se esta rodada já passou do prazo (outra começou): ela não grava nada no banco */
  vencida?: () => boolean
}

export type ResumoComMudanca = ResumoAtualizacao & { mudou: boolean }

/** Roda os detectores em paralelo e atualiza o banco. `mudou` = alguma linha mudou de verdade. */
export async function atualizarBiblioteca(op: OpcoesAtualizacao = {}): Promise<ResumoComMudanca> {
  const t0 = Date.now()
  const resumo: ResumoComMudanca = { porLoja: {}, erros: [], duracaoMs: 0, mudou: false }
  const intervalo = op.intervaloCarosMs ?? 3600_000
  const rodar = DETECTORES.filter((d) => !op.leve || BARATOS.has(d.loja) || t0 - (ultimaCara.get(d.loja) ?? 0) >= intervalo)
  for (const d of rodar) if (!BARATOS.has(d.loja)) ultimaCara.set(d.loja, t0)
  const resultados = await Promise.allSettled(rodar.map((d) => d.detectar()))
  if (op.vencida?.()) {
    registrar('atualizar biblioteca: rodada vencida, resultado descartado')
    return resumo
  }
  resultados.forEach((r, i) => {
    const loja = rodar[i].loja
    if (r.status === 'rejected') {
      // Fonte falhou: não conclui nada (nem "desinstalado"); a próxima rodada tenta de novo.
      resumo.erros.push(`${loja}: ${String(r.reason)}`)
      ultimaCara.delete(loja)
      return
    }
    const ids = new Set<string>()
    for (const j of r.value) {
      if (gravar(j, t0) > 0) resumo.mudou = true
      ids.add(j.id)
    }
    resumo.porLoja[loja] = r.value.length
    // O que era desta loja e sumiu do PC continua na biblioteca, como "não instalado".
    const antigos = consultar<{ id: string }>('SELECT id FROM jogos WHERE loja = ? AND manual = 0 AND instalado = 1', [loja])
    const acao = decidirDesinstalacao(antigos.length, r.value.length, zeroPendente.has(loja))
    if (acao === 'aguardar') {
      zeroPendente.add(loja)
      registrar(`${loja}: veio com 0 jogos instalados (eram ${antigos.length}); espero a próxima rodada para confirmar`)
      return
    }
    zeroPendente.delete(loja)
    for (const { id } of antigos) {
      if (!ids.has(id) && executar('UPDATE jogos SET instalado = 0 WHERE id = ?', [id]) > 0) resumo.mudou = true
    }
  })
  try {
    if (reconciliarDuplicatas() > 0) resumo.mudou = true
  } catch (e) {
    registrar('duplicatas: erro', (e as Error).message)
  }
  resumo.duracaoMs = Date.now() - t0
  return resumo
}

/** Adiciona um jogo à mão (ports, emuladores, qualquer .exe). */
export function adicionarManual(exe: string, nome?: string): string {
  const id = `port:${createHash('sha1').update(exe.toLowerCase()).digest('hex').slice(0, 12)}`
  const nomeFinal = nome?.trim() || basename(dirname(exe)) || basename(exe, '.exe')
  const agora = Date.now()
  executar(
    `INSERT INTO jogos (id, loja, id_loja, nome, instalado, pasta, exe, lancar, manual, status, visto_em, criado_em)
     VALUES (?, 'port', ?, ?, 1, ?, ?, ?, 1, 'backlog', ?, ?)
     ON CONFLICT(id) DO UPDATE SET nome = excluded.nome, instalado = 1, oculto = 0`,
    [id, id.slice(5), nomeFinal, dirname(exe), exe, JSON.stringify({ tipo: 'exe', caminho: exe, pasta: dirname(exe) }), agora, agora]
  )
  return id
}

export function listarJogos(): JogoUI[] {
  const linhas = consultar<Record<string, any>>(
    `SELECT j.*, COALESCE(s.minutos, 0) AS minutos_zenith, COALESCE(s.qtd, 0) AS qtd_sessoes, s.ultima AS ultima_sessao
     FROM jogos j
     LEFT JOIN (
       SELECT jogo_id, SUM((COALESCE(fim, inicio) - inicio) / 60000.0) AS minutos, COUNT(*) AS qtd, MAX(COALESCE(fim, inicio)) AS ultima
       FROM sessoes GROUP BY jogo_id
     ) s ON s.jogo_id = j.id
     ORDER BY COALESCE(s.ultima, j.ultima_vez, 0) DESC, j.nome COLLATE NOCASE`
  )
  return linhas.map((l) => ({
    id: l.id,
    loja: l.loja as Loja,
    nome: l.nome,
    instalado: !!l.instalado,
    pasta: l.pasta ?? undefined,
    arteAppId: l.steam_app_id ?? l.arte_app_id ?? undefined,
    capaUrl: l.capa_url ?? undefined,
    capaPropria: l.capa_propria ?? undefined,
    heroiUrl: l.heroi_url ?? undefined,
    minutos: Math.round(Math.max(l.minutos_zenith, l.minutos_loja ?? 0)),
    minutosZenith: Math.round(l.minutos_zenith),
    sessoes: l.qtd_sessoes,
    ultimaVez: Math.max(l.ultima_sessao ?? 0, l.ultima_vez ?? 0) || undefined,
    status: l.status as Status,
    nota: l.nota ?? undefined,
    manual: !!l.manual,
    oculto: !!l.oculto,
    possuido: !!l.possuido,
    podeInstalar: !!l.instalar,
    podeDesinstalar: !!l.desinstalar && !!l.instalado,
    conqTotal: l.conq_total ?? undefined,
    conqFeitas: l.conq_feitas ?? undefined
  }))
}

export function alterarJogo(id: string, campos: { status?: Status; nota?: number | null; oculto?: boolean; nome?: string }): void {
  if (campos.status) executar('UPDATE jogos SET status = ? WHERE id = ?', [campos.status, id])
  if (campos.nota !== undefined) executar('UPDATE jogos SET nota = ? WHERE id = ?', [campos.nota, id])
  if (campos.oculto !== undefined) executar('UPDATE jogos SET oculto = ? WHERE id = ?', [campos.oculto ? 1 : 0, id])
  if (campos.nome?.trim()) {
    executar('UPDATE jogos SET nome = ? WHERE id = ?', [campos.nome.trim(), id])
    definirAjuste(`nome_editado:${id}`, '1') // renomeado por ele: nunca é apagado nem juntado automaticamente
  }
}

export function removerManual(id: string): void {
  const j = consultar<{ capa_propria: string | null }>('SELECT capa_propria FROM jogos WHERE id = ? AND manual = 1', [id])[0]
  if (!j) return
  apagarJogos([id])
  void apagarArquivoCapa(j.capa_propria)
}

/** Dados de lançamento/pasta de um jogo (uso interno do processo principal). */
export function dadosJogo(id: string): { nome: string; pasta?: string; exe?: string; lancar?: any; instalar?: any; desinstalar?: any; instalado: boolean; loja: Loja } | null {
  const l = consultar<Record<string, any>>('SELECT nome, pasta, exe, lancar, instalar, desinstalar, instalado, loja FROM jogos WHERE id = ?', [id])[0]
  if (!l) return null
  return {
    nome: l.nome, pasta: l.pasta ?? undefined, exe: l.exe ?? undefined, loja: l.loja, instalado: !!l.instalado,
    lancar: l.lancar ? JSON.parse(l.lancar) : undefined, instalar: l.instalar ? JSON.parse(l.instalar) : undefined,
    desinstalar: l.desinstalar ? JSON.parse(l.desinstalar) : undefined
  }
}
