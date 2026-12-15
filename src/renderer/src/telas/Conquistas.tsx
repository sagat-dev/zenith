import { useState } from 'react'
import * as I from '../components/Icones'
import { Capa, Progresso, Selo } from '../components/Base'
import { api, plural, useIpc } from '../estado'
import { ICONE_LOJA } from '../components/IconesLojas'
import { LOJAS } from '../dados'
import './estatisticas.css'
import type { ConquistaUI, JogoUI, ResumoConquistas } from '../../../compartilhado/tipos'

/** Raridade pela % global de jogadores (referência única: ultra < 5%, rara < 15%). */
export function rotuloRaridade(pct?: number): { classe: 'ultra' | 'rara' | 'comum'; txt: string } | null {
  if (pct == null) return null
  const v = pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
  if (pct < 5) return { classe: 'ultra', txt: `Ultra rara · ${v}%` }
  if (pct < 15) return { classe: 'rara', txt: `Rara · ${v}%` }
  return { classe: 'comum', txt: `Comum · ${v}%` }
}

function dicaRaridade(pct?: number): string | undefined {
  const r = rotuloRaridade(pct)
  if (!r) return undefined
  const v = pct!.toLocaleString('pt-BR', { maximumFractionDigits: 1 })
  return r.classe === 'ultra' ? `Ultra rara: só ${v}% dos jogadores têm` : r.classe === 'rara' ? `Rara: ${v}% dos jogadores têm` : `Comum: ${v}% dos jogadores têm`
}

export function IconeConquistaReal({ c, tamanho = 46 }: { c: ConquistaUI; tamanho?: number }) {
  const src = c.desbloqueadaEm ? c.icone : c.iconeCinza ?? c.icone
  return (
    <div className={`icone-conq real ${c.desbloqueadaEm ? '' : 'bloqueada'}`} style={{ width: tamanho, height: tamanho }}>
      {src ? <img src={src} alt="" draggable={false} loading="lazy" decoding="async" /> : <I.Trofeu color="#fff" />}
    </div>
  )
}

export function LinhaConquista({ c, jogoNome, abrir }: { c: ConquistaUI; jogoNome?: string; abrir?: () => void }) {
  const r = rotuloRaridade(c.pct)
  const secreta = c.oculta && !c.desbloqueadaEm
  return (
    <div
      className={`conquista ${abrir ? 'clicavel' : ''}`}
      onClick={abrir}
      {...(abrir
        ? {
            role: 'button',
            tabIndex: 0,
            onKeyDown: (e: React.KeyboardEvent) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                abrir()
              }
            }
          }
        : {})}
    >
      <IconeConquistaReal c={c} tamanho={jogoNome ? 40 : 46} />
      <div className="txt">
        <b style={{ color: c.desbloqueadaEm ? undefined : 'var(--texto-2)' }}>{secreta ? 'Conquista secreta' : c.nome}</b>
        <small>{jogoNome ? `${jogoNome} · ` : ''}{secreta ? 'Os detalhes aparecem quando você conseguir.' : c.descricao}</small>
      </div>
      <div className="lado">
        {jogoNome ? <Selo loja={c.plataforma === 'manual' ? 'port' : c.plataforma} /> : r && <span className={`raridade ${r.classe}`} title={dicaRaridade(c.pct)}>{r.txt}</span>}
        {jogoNome
          ? r && <span className={`raridade ${r.classe}`} title={dicaRaridade(c.pct)}>{c.pct!.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</span>
          : <small>{c.desbloqueadaEm ? `Desbloqueada em ${new Date(c.desbloqueadaEm).toLocaleDateString('pt-BR')}` : 'Bloqueada'}</small>}
      </div>
    </div>
  )
}

const POUCOS = 6

export function Conquistas({ jogos, abrir, irContas }: { jogos: JogoUI[]; abrir: (id: string) => void; irContas: () => void }) {
  const { dados: resumo, erro } = useIpc<ResumoConquistas>(() => api()?.conquistas.resumo(), [jogos])
  // Tela enxuta (pedido dele): só os mais perto de 100% e as últimas conquistas; o resto fica atrás de "Mostrar mais".
  const [todosPerto, setTodosPerto] = useState(false)
  const [todasRecentes, setTodasRecentes] = useState(false)

  const comConq = jogos.filter((j) => !j.oculto && (j.conqTotal ?? 0) > 0)
  if (resumo && resumo.total === 0) {
    return (
      <div className="pagina">
        <div className="cabecalho"><div><h1>Conquistas</h1><p>Todas as lojas num lugar só, com a origem de cada uma.</p></div></div>
        <div className="vazio">
          <I.Trofeu />
          <b>Nenhuma conquista ainda</b>
          <span>Conecte a Steam em Configurações, em Lojas. As conquistas de todos os jogos da conta aparecem aqui, inclusive dos que não estão instalados.</span>
          <button className="botao primario" onClick={irContas}>Ir para Contas</button>
        </div>
      </div>
    )
  }
  const pctTotal = resumo && resumo.total ? Math.round((resumo.feitas / resumo.total) * 100) : 0
  // "Mais perto de 100%": começados e não completos, maior porcentagem primeiro.
  const perto = comConq
    .filter((j) => (j.conqFeitas ?? 0) > 0 && j.conqFeitas! < j.conqTotal!)
    .sort((a, b) => b.conqFeitas! / b.conqTotal! - a.conqFeitas! / a.conqTotal!)
  return (
    <div className="pagina">
      <div className="cabecalho"><div><h1>Conquistas</h1><p>Todas as lojas num lugar só, com a origem de cada uma.</p></div></div>
      {erro && <div className="aviso-caixa erro" role="alert"><I.Info /><div>Não consegui ler as conquistas: {erro}</div></div>}
      <div className="resumo-topo">
        <div className="kpi destaque"><small>Desbloqueadas</small><b>{resumo?.feitas ?? '–'}<span>/ {resumo?.total ?? '–'}</span></b><div className="rodape-kpi">{pctTotal}% de tudo · {plural(comConq.length, 'jogo', 'jogos')}</div></div>
        <div className="kpi"><small>Jogos 100%</small><b>{resumo?.jogos100.length ?? 0}</b><div className="rodape-kpi" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{resumo?.jogos100.map((j) => j.nome).join(', ') || 'nenhum ainda'}</div></div>
        <div className="kpi"><small>Mais rara que você tem</small><b>{resumo?.maisRara?.pct != null ? resumo.maisRara.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : '–'}<span>%</span></b><div className="rodape-kpi" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{resumo?.maisRara ? `${resumo.maisRara.nome} · ${resumo.maisRara.jogoNome}` : '—'}</div></div>
        <div className="kpi"><small>Começados</small><b>{comConq.filter((j) => (j.conqFeitas ?? 0) > 0).length}</b><div className="rodape-kpi">jogos com ao menos 1 conquista</div></div>
      </div>
      <div className="grade-2">
        <div className="bloco">
          <h3>Mais perto de 100%<span className="extra">{plural(perto.length, 'jogo', 'jogos')}</span></h3>
          {perto.length === 0 && <p className="vazio-texto">Nenhum jogo começado e incompleto por enquanto.</p>}
          {perto.slice(0, todosPerto ? 40 : POUCOS).map((j) => {
            const pct = (j.conqFeitas! / j.conqTotal!) * 100
            const Ic = ICONE_LOJA[j.loja]
            return (
              <button className="linha-jogo-conq" key={j.id} onClick={() => abrir(j.id)} style={{ width: '100%', textAlign: 'left' }}>
                <div className="mini-capa"><Capa jogo={j} /></div>
                <div style={{ minWidth: 0 }}>
                  <b style={{ display: 'block', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{j.nome}</b>
                  <small className="sub-loja" title={LOJAS[j.loja].nome}><Ic />faltam {j.conqTotal! - j.conqFeitas!}</small>
                </div>
                <Progresso pct={pct} />
                <span className="fr">{j.conqFeitas}/{j.conqTotal}</span>
              </button>
            )
          })}
          {perto.length > POUCOS && <button className="mostrar-mais" onClick={() => setTodosPerto((v) => !v)}>{todosPerto ? 'Mostrar menos' : `Mostrar mais ${Math.min(perto.length, 40) - POUCOS}`}</button>}
        </div>
        <div className="bloco">
          <h3>Recentes</h3>
          {resumo && resumo.recentes.length === 0 && <p className="vazio-texto">Nenhuma conquista recente.</p>}
          {resumo?.recentes.slice(0, todasRecentes ? undefined : POUCOS).map((c) => <LinhaConquista key={c.jogoId + c.apiNome} c={c} jogoNome={c.jogoNome} abrir={() => abrir(c.jogoId)} />)}
          {resumo && resumo.recentes.length > POUCOS && <button className="mostrar-mais" onClick={() => setTodasRecentes((v) => !v)}>{todasRecentes ? 'Mostrar menos' : `Mostrar mais ${resumo.recentes.length - POUCOS}`}</button>}
        </div>
      </div>
    </div>
  )
}
