import { useEffect, useRef, useState } from 'react'
import * as I from '../components/Icones'
import { Capa, Progresso, Selo, Toast } from '../components/Base'
import { LOJAS, STATUS, type Status } from '../dados'
import { api, dataCurta, formatarDuracao, formatarMinutos, quandoFoi, useAgora, useAviso } from '../estado'
import type { ConquistaUI, JogoUI, NotaUI, SessaoAtiva, SessaoUI } from '../../../compartilhado/tipos'
import { GaleriaGravacoes } from '../components/GaleriaGravacoes'
import { IconeConquistaReal } from './Conquistas'
import './jogo.css'

interface Props {
  jogo?: JogoUI
  ativas: SessaoAtiva[]
  voltar: () => void
  sincronizar: () => void
}

export function PaginaJogo({ jogo, ativas, voltar, sincronizar }: Props) {
  const [sessoes, setSessoes] = useState<SessaoUI[]>([])
  const [notas, setNotas] = useState<NotaUI[]>([])
  const [conquistas, setConquistas] = useState<ConquistaUI[]>([])
  const [filtroConq, setFiltroConq] = useState<'todas' | 'feitas' | 'faltam'>('todas')
  const [atualizandoConq, setAtualizandoConq] = useState(false)
  const [texto, setTexto] = useState('')
  const [previa, setPrevia] = useState<number | null>(null)
  const [editandoNome, setEditandoNome] = useState(false)
  const nomeCancelado = useRef(false)
  const [expandirConq, setExpandirConq] = useState(false)
  const [confirmarRemover, setConfirmarRemover] = useState(false)
  const [aviso, setAviso] = useAviso()
  const id = jogo?.id

  useEffect(() => {
    if (!id) return
    setExpandirConq(false)
    setConfirmarRemover(false)
    const carregar = () => {
      api()?.jogo.sessoes(id).then(setSessoes)
      api()?.notas.listar(id).then(setNotas)
      api()?.conquistas.doJogo(id).then(setConquistas)
    }
    carregar()
    const a = api()?.notas.aoMudar((j) => j === id && carregar())
    const b = api()?.biblioteca.aoMudar(carregar)
    return () => {
      a?.()
      b?.()
    }
  }, [id])

  if (!jogo) {
    return (
      <div className="pagina">
        <div className="vazio"><I.Biblioteca /><b>Jogo não encontrado</b><button className="botao" onClick={voltar}>Voltar à biblioteca</button></div>
      </div>
    )
  }

  const ativa = ativas.find((a) => a.jogoId === jogo.id)
  const media = jogo.sessoes ? (jogo.minutosZenith ?? 0) / jogo.sessoes : 0
  const conqFeitas = conquistas.filter((c) => c.desbloqueadaEm).length
  const conqTotal = conquistas.length || jogo.conqTotal || 0
  const conqFeitasN = conquistas.length ? conqFeitas : jogo.conqFeitas ?? 0
  const alterar = (c: { status?: Status; nota?: number | null; oculto?: boolean; nome?: string }) => api()?.jogo.alterar(jogo.id, c)

  async function atualizarConquistas() {
    setAtualizandoConq(true)
    try {
      await api()?.conquistas.atualizarJogo(jogo!.id)
      setConquistas((await api()?.conquistas.doJogo(jogo!.id)) ?? [])
    } catch (e) {
      setAviso(`Não consegui buscar as conquistas: ${e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'erro desconhecido'}`)
    } finally {
      setAtualizandoConq(false)
    }
  }

  const semInstalador = jogo.loja === 'xbox' && !jogo.instalado && !jogo.podeInstalar

  async function jogar() {
    try {
      if (!jogo!.instalado) {
        if (!jogo!.podeInstalar) return setAviso(`Não está instalado. Instale pela ${LOJAS[jogo!.loja].nome}.`)
        const r = await api()?.jogo.instalar(jogo!.id)
        return setAviso(r?.ok ? `A ${LOJAS[jogo!.loja].nome} vai abrir para instalar. Quando terminar, o botão vira "Jogar".` : `Não consegui: ${r?.erro ?? 'erro desconhecido'}`)
      }
      const r = await api()?.jogo.lancar(jogo!.id)
      setAviso(r?.ok ? `Abrindo ${jogo!.nome}…` : `Não consegui abrir: ${r?.erro ?? 'erro desconhecido'}`)
    } catch (e) {
      setAviso(`Não consegui: ${mensagemErro(e)}`)
    }
  }

  async function desinstalar() {
    try {
      const r = await api()?.jogo.desinstalar(jogo!.id)
      if (!r || r.cancelado) return
      setAviso(r.ok ? `Desinstalação de ${jogo!.nome} iniciada. Quando terminar, ele aparece como não instalado.` : `Não consegui desinstalar: ${r.erro ?? 'erro desconhecido'}`)
    } catch (e) {
      setAviso(`Não consegui desinstalar: ${mensagemErro(e)}`)
    }
  }

  async function salvarNota() {
    if (!texto.trim()) return
    try {
      await api()?.notas.adicionar(jogo!.id, texto)
      setTexto('')
    } catch (e) {
      setAviso(`Não consegui salvar a anotação: ${mensagemErro(e)}`)
    }
  }

  return (
    <div>
      <div className="heroi">
        <Capa jogo={jogo} tipo="heroi" />
        <div className="info">
          <div className="capa-mini"><Capa jogo={jogo} /></div>
          <div style={{ minWidth: 0 }}>
            <Selo loja={jogo.loja} comNome />
            {editandoNome ? (
              <input
                className="nome-editavel"
                autoFocus
                aria-label="Nome do jogo"
                spellCheck={false}
                autoComplete="off"
                defaultValue={jogo.nome}
                onBlur={(e) => {
                  const novo = e.target.value.trim()
                  const cancelou = nomeCancelado.current
                  nomeCancelado.current = false
                  setEditandoNome(false)
                  if (!cancelou && novo && novo !== jogo.nome) alterar({ nome: novo })
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') (e.target as HTMLInputElement).blur()
                  if (e.key === 'Escape') {
                    nomeCancelado.current = true
                    setEditandoNome(false)
                  }
                }}
              />
            ) : (
              <h1 onDoubleClick={() => { nomeCancelado.current = false; setEditandoNome(true) }} onKeyDown={(e) => { if (e.key === 'F2') { nomeCancelado.current = false; setEditandoNome(true) } }} tabIndex={0} title="Dois cliques para renomear">{jogo.nome}</h1>
            )}
            <div className="sub">
              {ativa ? (
                <span style={{ color: '#bbf7d0' }}><span className="ponto-vivo" />Jogando agora · <TempoSessao inicio={ativa.inicio} /></span>
              ) : (
                <span><I.Relogio width={14} height={14} style={{ verticalAlign: -2, marginRight: 6 }} />{jogo.minutos > 0 ? formatarMinutos(jogo.minutos) : jogo.possuido && !jogo.instalado ? 'A loja não informa as horas' : 'Sem tempo registrado'}</span>
              )}
              <span>Última vez: {quandoFoi(jogo.ultimaVez)}</span>
              {!jogo.instalado && <span>Não instalado</span>}
            </div>
          </div>
          <div className="botoes">
            {jogo.loja !== 'steam' && (
              <button className="botao-icone" aria-label="Levar conquistas para a Steam" title="Levar conquistas para a Steam" onClick={sincronizar}><I.Sincronizar /></button>
            )}
            <button className="botao-icone" aria-label="Trocar a capa" title="Trocar a capa (escolher uma imagem)" onClick={() => api()?.jogo.trocarCapa(jogo.id)}><I.Imagem /></button>
            {jogo.capaPropria && (
              <button className="botao-icone" aria-label="Voltar à capa da loja" title="Voltar à capa da loja" onClick={() => api()?.jogo.trocarCapa(jogo.id, true)}><I.Fechar width={12} height={12} /></button>
            )}
            {jogo.pasta && <button className="botao-icone" aria-label="Abrir pasta do jogo" title="Abrir pasta do jogo" onClick={() => api()?.jogo.abrirPasta(jogo.id)}><I.Pasta /></button>}
            {jogo.podeDesinstalar && !ativa && (
              <button className="botao-icone" aria-label="Desinstalar o jogo" title="Desinstalar o jogo" onClick={desinstalar}><I.Lixeira /></button>
            )}
            <button
              className="botao-icone"
              aria-label={jogo.oculto ? 'Mostrar na biblioteca de novo' : jogo.manual ? 'Remover da biblioteca' : 'Ocultar da biblioteca'}
              title={jogo.oculto ? 'Mostrar na biblioteca de novo' : jogo.manual ? 'Remover da biblioteca' : 'Ocultar da biblioteca'}
              style={jogo.oculto ? { borderColor: 'var(--azul)', color: 'var(--azul-claro)' } : undefined}
              onClick={async () => {
                if (jogo.oculto) return alterar({ oculto: false })
                if (jogo.manual) return setConfirmarRemover(true)
                await alterar({ oculto: true })
                voltar()
              }}
            >
              <I.Olho />
            </button>
            <button
              className="botao primario grande"
              onClick={jogar}
              disabled={!!ativa || semInstalador}
              title={semInstalador ? 'A Microsoft não oferece este jogo para PC' : undefined}
            >
              {jogo.instalado ? <I.Play /> : <I.Baixar />}
              {ativa ? 'Em execução' : jogo.instalado ? 'Jogar' : jogo.podeInstalar ? (jogo.loja === 'xbox' ? 'Instalar pelo app Xbox' : 'Instalar') : 'Não instalado'}
            </button>
          </div>
        </div>
      </div>

      {confirmarRemover && (
        <div className="aviso-caixa confirmar" role="alertdialog" aria-label="Confirmar remoção" style={{ margin: '16px 36px 0' }}>
          <I.Info />
          <div><b>Remover {jogo.nome} da biblioteca?</b> Ele foi adicionado à mão e sai da lista. Isso não apaga o jogo do PC.</div>
          <div className="botoes">
            <button className="botao fantasma" onClick={() => setConfirmarRemover(false)}>Cancelar</button>
            <button
              className="botao primario"
              autoFocus
              onClick={async () => {
                setConfirmarRemover(false)
                try {
                  await api()?.jogo.remover(jogo.id)
                  voltar()
                } catch (e) {
                  setAviso(`Não consegui remover: ${e instanceof Error ? e.message : 'erro desconhecido'}`)
                }
              }}
            >Remover</button>
          </div>
        </div>
      )}

      <div className="duas-colunas">
        <div>
          <div className="bloco">
            <h3>
              <I.Trofeu width={16} height={16} />Conquistas
              <span className="extra">
                {conquistas.length > 0 && `${conquistas.filter((c) => c.desbloqueadaEm).length} de ${conquistas.length} · ${Math.round((conquistas.filter((c) => c.desbloqueadaEm).length / conquistas.length) * 100)}%`}
                {jogo.loja === 'steam' && jogo.possuido && (
                  <button className="mini-botao" aria-label="Buscar de novo na Steam" title="Buscar de novo na Steam" onClick={atualizarConquistas} disabled={atualizandoConq}>
                    <I.Sincronizar width={13} height={13} className={atualizandoConq ? 'girando' : ''} />
                  </button>
                )}
              </span>
            </h3>
            {conquistas.length === 0 ? (
              <div className="vazio pequeno">
                <span>
                  {jogo.loja === 'steam'
                    ? jogo.possuido
                      ? atualizandoConq ? 'Buscando na Steam…' : 'Este jogo não tem conquistas na Steam, ou ainda não foram buscadas (clique no ↻).'
                      : 'Conecte a Steam em Configurações, em Lojas, para ver as conquistas deste jogo.'
                    : textoSemConquistas(jogo.loja)}
                </span>
              </div>
            ) : (
              <>
                <div style={{ marginBottom: 12 }}>
                  <Progresso pct={(conquistas.filter((c) => c.desbloqueadaEm).length / conquistas.length) * 100} ouro={conquistas.every((c) => c.desbloqueadaEm)} />
                </div>
                <div className="segmentado" role="group" aria-label="Filtrar conquistas" style={{ marginBottom: 10 }}>
                  {(['todas', 'feitas', 'faltam'] as const).map((f) => (
                    <button key={f} aria-pressed={filtroConq === f} className={filtroConq === f ? 'ativo' : ''} onClick={() => setFiltroConq(f)}>
                      {f === 'todas' ? 'Todas' : f === 'feitas' ? 'Desbloqueadas' : 'Faltam'}
                    </button>
                  ))}
                </div>
                {(() => {
                  const filtradas = conquistas.filter((c) => filtroConq === 'todas' || (filtroConq === 'feitas') === !!c.desbloqueadaEm)
                  // sem expandir: todas as desbloqueadas e só as 8 bloqueadas mais comuns (as mais fáceis de pegar)
                  const bloq = filtradas.filter((c) => !c.desbloqueadaEm).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1))
                  const proximas = new Set(bloq.slice(0, LIMITE_BLOQUEADAS))
                  const vis = expandirConq ? filtradas : filtradas.filter((c) => c.desbloqueadaEm || proximas.has(c))
                  return (
                    <>
                      {vis.map((c) => <ConquistaJogo key={c.plataforma + c.apiNome} c={c} />)}
                      {filtradas.length > vis.length && (
                        <button className="botao mostrar-todas" onClick={() => setExpandirConq(true)}>Mostrar todas as {filtradas.length}</button>
                      )}
                      {expandirConq && bloq.length > LIMITE_BLOQUEADAS && (
                        <button className="botao mostrar-todas" onClick={() => setExpandirConq(false)}>Mostrar menos</button>
                      )}
                    </>
                  )
                })()}
              </>
            )}
          </div>
          <div className="bloco">
            <h3><I.Relogio width={16} height={16} />Sessões<span className="extra">{sessoes.length ? `${sessoes.length} registradas pelo Zenith` : ''}</span></h3>
            {sessoes.length === 0 ? (
              <div className="vazio pequeno"><span>Nenhuma sessão ainda. Abra o jogo com o Zenith aberto e o tempo passa a ser contado sozinho.</span></div>
            ) : (
              sessoes.slice(0, 12).map((s) => (
                <div className="marca-tempo" key={s.inicio}>
                  <time style={{ width: 130 }}>{dataCurta(s.inicio)} {new Date(s.inicio).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</time>
                  <span>{formatarMinutos((s.fim - s.inicio) / 60000)}</span>
                </div>
              ))
            )}
          </div>
          <GaleriaGravacoes jogoId={jogo.id} nomeJogo={jogo.nome} />
        </div>

        <div>
          <div className="bloco">
            <h3><I.Grafico width={16} height={16} />Resumo</h3>
            <div className="numeros">
              <div className="numero">
                <small>Tempo total</small>
                {jogo.minutos > 0 ? <b>{formatarMinutos(jogo.minutos)}</b> : <b>—</b>}
                {jogo.minutos > 0 && jogo.sessoes === 0 && <em className="rodape-num">informado pela loja</em>}
              </div>
              <div className="numero">
                <small>Conquistas</small>
                {conqTotal > 0 ? <b>{conqFeitasN}/{conqTotal}<span>{Math.round((conqFeitasN / conqTotal) * 100)}%</span></b> : <b>—</b>}
              </div>
              <div className="numero">
                <small>Sessões no Zenith</small>
                <b>{jogo.sessoes}</b>
                {media > 0 && <em className="rodape-num">média de {formatarMinutos(media)}</em>}
              </div>
              <div className="numero"><small>Loja</small><b style={{ fontSize: 16 }}>{LOJAS[jogo.loja].nome}</b></div>
            </div>
          </div>

          <div className="bloco">
            <h3><I.Nota width={16} height={16} />Minha análise</h3>
            <div className="seletor-status" role="radiogroup" aria-label="Status">
              {(Object.keys(STATUS) as Status[]).map((s) => {
                const Ic = { jogando: I.Controle, backlog: I.Pilha, zerado: I.Bandeira, completo: I.Estrela4 }[s]
                return (
                  <button key={s} role="radio" aria-checked={jogo.status === s} className={`${s} ${jogo.status === s ? 'ativo' : ''}`} onClick={() => alterar({ status: s })}>
                    <Ic />{STATUS[s]}
                  </button>
                )
              })}
            </div>
            <div className="nota-linha">
              <span className="nota-rotulo">Nota</span>
              <span className="nota-valor">{jogo.nota != null ? `${jogo.nota}/10` : 'sem nota'}</span>
            </div>
            <div className="estrelas clicavel" style={{ marginBottom: 14 }} role="group" aria-label="Nota de 0 a 10" onMouseLeave={() => setPrevia(null)}>
              {Array.from({ length: 10 }, (_, i) => {
                const ate = previa ?? jogo.nota ?? 0
                return (
                  <i
                    key={i}
                    className={`${i < ate ? 'on' : ''} ${previa != null && i < previa ? 'previa' : ''}`}
                    role="button"
                    tabIndex={0}
                    title={`${i + 1}${jogo.nota === i + 1 ? ' (clique para tirar a nota)' : ''}`}
                    aria-label={`Nota ${i + 1}`}
                    aria-pressed={jogo.nota === i + 1}
                    onMouseEnter={() => setPrevia(i + 1)}
                    onClick={() => alterar({ nota: jogo.nota === i + 1 ? null : i + 1 })}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault()
                        alterar({ nota: jogo.nota === i + 1 ? null : i + 1 })
                      }
                    }}
                  />
                )
              })}
            </div>
            <textarea
              className="notas-area"
              aria-label="Anotação"
              spellCheck
              style={{ minHeight: 80 }}
              placeholder="Escreva uma anotação… (Ctrl+Enter salva)"
              value={texto}
              onChange={(e) => setTexto(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && e.ctrlKey && salvarNota()}
            />
            <div style={{ display: 'flex', justifyContent: 'flex-end', margin: '8px 0 6px' }}>
              <button className="botao primario" onClick={salvarNota} disabled={!texto.trim()}>Salvar anotação</button>
            </div>
            {notas.map((n) => (
              <div className="marca-tempo nota" key={n.id}>
                <time>{dataCurta(n.criadaEm)}</time>
                <span style={{ flex: 1, userSelect: 'text', whiteSpace: 'pre-wrap' }}>
                  {n.minutoSessao != null && <em className="min-sessao">{n.minutoSessao} min de sessão · </em>}
                  {n.texto}
                </span>
                <button className="apagar-nota" aria-label="Apagar anotação" title="Apagar" onClick={() => api()?.notas.apagar(n.id, jogo.id)}><I.Fechar width={10} height={10} /></button>
              </div>
            ))}
          </div>
        </div>
      </div>
      <Toast texto={aviso} />
    </div>
  )
}

const LIMITE_BLOQUEADAS = 8

/** Erro do IPC sem o prefixo "Error invoking remote method ...". */
function mensagemErro(e: unknown): string {
  return e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'erro desconhecido'
}

function textoSemConquistas(loja: JogoUI['loja']): string {
  if (loja === 'epic') return 'A Epic não libera as conquistas para outros apps.'
  if (loja === 'rockstar') return 'A Rockstar não tem como ler as conquistas.'
  if (loja === 'xbox' || loja === 'gog') return 'Este jogo não tem conquistas, ou elas ainda não foram buscadas.'
  return 'Esta loja não tem conquistas.'
}

/** Cronômetro da sessão ao vivo: só este pedaço re-renderiza a cada segundo, não a página inteira. */
function TempoSessao({ inicio }: { inicio: number }) {
  const agora = useAgora()
  return <>{formatarDuracao(agora - inicio)}</>
}

function ConquistaJogo({ c }: { c: ConquistaUI }) {
  const feita = !!c.desbloqueadaEm
  const secreta = c.oculta && !feita
  return (
    <div className={`conquista ${feita ? '' : 'jc-bloqueada'}`}>
      <IconeConquistaReal c={c} />
      <div className="txt">
        <b>{secreta ? 'Conquista secreta' : c.nome}</b>
        {!secreta && c.descricao && <small>{c.descricao}</small>}
      </div>
      <div className="lado">
        {feita ? (
          <small>Desbloqueada em {new Date(c.desbloqueadaEm!).toLocaleDateString('pt-BR')}</small>
        ) : (
          c.pct != null && <small>{c.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% dos jogadores</small>
        )}
      </div>
    </div>
  )
}
