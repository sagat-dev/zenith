import { useEffect, useState } from 'react'
import { Capa } from '../components/Base'
import { ICONE_LOJA } from '../components/IconesLojas'
import './estatisticas.css'
import { LOJAS, type Loja } from '../dados'
import { api, formatarMinutos, plural } from '../estado'
import type { EstadoContas, JogoUI, ResumoConquistas, SessaoUI } from '../../../compartilhado/tipos'

/* ─────────── Estatísticas (sessões registradas pelo Zenith) ─────────── */
const NOMES_MES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']

export function Estatisticas({ jogos }: { jogos: JogoUI[] }) {
  const [sessoes, setSessoes] = useState<(SessaoUI & { jogoId: string })[]>([])
  useEffect(() => {
    api()?.sessoes.todas().then(setSessoes)
  }, [jogos])
  const [resumo, setResumo] = useState<ResumoConquistas | null>(null)
  useEffect(() => {
    api()?.conquistas.resumo().then(setResumo)
  }, [jogos])
  const [contas, setContas] = useState<EstadoContas | null>(null)
  useEffect(() => {
    api()?.contas.estado().then(setContas).catch(() => undefined)
  }, [jogos])
  const agora = new Date()
  const meses = Array.from({ length: 6 }, (_, i) => {
    const d = new Date(agora.getFullYear(), agora.getMonth() - 5 + i, 1)
    return { ano: d.getFullYear(), mes: d.getMonth(), min: 0 }
  })
  const visiveis = jogos.filter((j) => !j.oculto)
  const porLoja = new Map<Loja, number>()
  const nJogos = new Map<Loja, number>()
  let minTotal = 0
  let comTempo = 0
  for (const j of visiveis) {
    nJogos.set(j.loja, (nJogos.get(j.loja) ?? 0) + 1)
    if (j.minutos > 0) {
      minTotal += j.minutos
      comTempo++
      porLoja.set(j.loja, (porLoja.get(j.loja) ?? 0) + j.minutos)
    }
  }
  const pctConq = resumo && resumo.total ? Math.round((resumo.feitas / resumo.total) * 100) : 0
  const minSessoes = sessoes.reduce((t, x) => t + (x.fim - x.inicio), 0) / 60000
  const dias = new Set<string>()
  for (const s of sessoes) {
    const min = (s.fim - s.inicio) / 60000
    const d = new Date(s.inicio)
    dias.add(d.toDateString())
    const m = meses.find((x) => x.ano === d.getFullYear() && x.mes === d.getMonth())
    if (m) m.min += min
  }
  // sequência de dias seguidos jogando, terminando hoje ou ontem
  let seq = 0
  for (let i = 0; i < 400; i++) {
    const d = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate() - i).toDateString()
    if (dias.has(d)) seq++
    else if (i > 0) break
  }
  const max = Math.max(1, ...meses.map((m) => m.min))
  // toda loja com jogos entra, e as conectadas também (mesmo sem horas ou sem jogos), as sem horas por último
  const conectadas = contas ? (['steam', 'epic', 'gog', 'xbox'] as const).filter((l) => contas[l]?.conectada) : []
  const lojas = [...new Set<Loja>([...nJogos.keys(), ...conectadas])]
    .map((l) => ({ loja: l, min: porLoja.get(l) ?? 0, jogos: nJogos.get(l) ?? 0 }))
    .sort((a, b) => b.min - a.min || b.jogos - a.jogos)
  const maxLoja = Math.max(1, ...lojas.map((l) => l.min))
  const top = [...visiveis].filter((j) => j.minutos > 0).sort((a, b) => b.minutos - a.minutos).slice(0, 8)
  const zerados = jogos.filter((j) => j.status === 'zerado' || j.status === 'completo').length

  return (
    <div className="pagina">
      <div className="cabecalho">
        <div><h1>Estatísticas</h1><p>Horas informadas pelas lojas e sessões registradas pelo Zenith.</p></div>
      </div>
      <div className="resumo-topo">
        <div className="kpi destaque"><small>Horas no total</small><b>{Math.round(minTotal / 60).toLocaleString('pt-BR')}<span>h</span></b><div className="rodape-kpi">em {plural(comTempo, 'jogo', 'jogos')} com tempo</div></div>
        <div className="kpi"><small>Conquistas</small><b>{resumo?.feitas.toLocaleString('pt-BR') ?? '–'}<span>/ {resumo?.total.toLocaleString('pt-BR') ?? '–'}</span></b><div className="rodape-kpi">{pctConq}% · {resumo?.jogos100.length ?? 0} jogos 100%</div></div>
        <div className="kpi"><small>Zerados ou 100%</small><b>{zerados}</b><div className="rodape-kpi">marcados por você</div></div>
        <div className="kpi"><small>Sessões no Zenith</small><b>{sessoes.length}</b><div className="rodape-kpi">{sessoes.length ? `sequência de ${seq} ${seq === 1 ? 'dia' : 'dias'}` : 'abra um jogo com o Zenith aberto'}</div></div>
      </div>
      <div className="grade-2">
        <div className="bloco">
          <h3>Horas por mês no Zenith</h3>
          {minSessoes <= 0 ? (
            <div className="vazio pequeno"><span>As sessões aparecem aqui quando você joga com o Zenith aberto.</span></div>
          ) : (
          <div className="grafico-barras">
            {meses.map((m) => (
              <div className="col" key={`${m.ano}-${m.mes}`} title={formatarMinutos(m.min)}>
                <small style={{ color: 'var(--texto-2)', fontWeight: 600 }}>{m.min ? formatarMinutos(m.min) : '–'}</small>
                <i style={{ height: `${Math.max(2, (m.min / max) * 78)}%`, opacity: m.min ? 1 : 0.25 }} />
                <small>{NOMES_MES[m.mes]}</small>
              </div>
            ))}
          </div>
          )}
        </div>
        <div className="bloco">
          <h3>Por loja</h3>
          {lojas.length === 0 ? (
            <div className="vazio pequeno"><span>Ainda sem jogos nas lojas.</span></div>
          ) : (
            <div className="barras-h">
              {lojas.map(({ loja: l, min, jogos: n }) => {
                const Ic = ICONE_LOJA[l]
                return (
                  <div className={`linha loja ${min > 0 ? '' : 'sem-horas'}`} key={l}>
                    <span className="ic-loja"><Ic /></span>
                    <span className="nome-loja">{LOJAS[l].nome}<em>{plural(n, 'jogo', 'jogos')}</em></span>
                    <div className="trilho"><i style={{ width: `${(min / maxLoja) * 100}%` }} /></div>
                    <b>{min > 0 ? formatarMinutos(min) : 'sem horas'}</b>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
      <div className="bloco" style={{ marginTop: 16 }}>
        <h3>Mais jogados</h3>
        {top.length === 0 ? (
          <div className="vazio pequeno"><span>Ainda sem tempo registrado.</span></div>
        ) : (
          <div className="barras-h">
            {top.map((j) => {
              const Ic = ICONE_LOJA[j.loja]
              return (
                <button className="linha rank" key={j.id} onClick={() => { location.hash = 'jogo/' + encodeURIComponent(j.id) }}>
                  <div className="capinha"><Capa jogo={j} /></div>
                  <span className="ic-loja" title={LOJAS[j.loja].nome}><Ic /></span>
                  <span className="nome" title={j.nome}>{j.nome}</span>
                  <div className="trilho"><i style={{ width: `${(j.minutos / top[0].minutos) * 100}%` }} /></div>
                  <b>{formatarMinutos(j.minutos)}</b>
                </button>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
