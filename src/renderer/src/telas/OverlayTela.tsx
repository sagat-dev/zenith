import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import * as I from '../components/Icones'
import { LOGO, Progresso } from '../components/Base'
import { IconeConquistaReal } from './Conquistas'
import { CONQ_P3R } from '../dados'
import { api, formatarDuracao, useAgora, useSessoesAtivas } from '../estado'
import type { AtalhosOverlay, ConquistaUI, EstadoObs, SessaoAtiva } from '../../../compartilhado/tipos'
import { ATALHOS_PADRAO } from '../../../compartilhado/atalhos'
import { HudFps } from '../components/HudFps'
import { limitarPosicao, lerPosicaoGuardada, type Pos } from '../../../compartilhado/overlayPos'
import '../overlay.css'

// Overlay: janela transparente por cima do jogo (Shift+F1 por padrão).
// Modos pelo hash: #demo (dados de exemplo, só para a foto do autoteste) e #aviso/<texto> (toast curto de atalho global).
// Em tela cheia exclusiva o Windows não deixa janelas por cima; use o jogo em janela sem bordas.

const CONQ_DEMO: ConquistaUI[] = CONQ_P3R.map((c, i) => ({
  jogoId: 'demo', plataforma: 'steam', apiNome: `d${i}`, nome: c.nome, descricao: c.desc, oculta: false,
  desbloqueadaEm: c.feita ? Date.now() - i * 86400000 : undefined, pct: c.pct
}))
const SESSAO_DEMO: SessaoAtiva = { jogoId: 'demo', nome: 'Persona 3 Reload', inicio: Date.now() - (72 * 60 + 40) * 1000 }
const OBS_DEMO = { instalado: true, aberto: true, websocketLigado: true, conectado: true, gravando: false, replayAtivo: true, doZenith: true, pastaGravacoes: '' } as EstadoObs

export function OverlayTela() {
  // as janelas de aviso e de "gravando" são reaproveitadas: o main troca o hash em vez de criar uma janela nova
  const [hash, setHash] = useState(location.hash)
  useEffect(() => {
    const f = () => setHash(location.hash)
    window.addEventListener('hashchange', f)
    return () => window.removeEventListener('hashchange', f)
  }, [])
  if (hash.startsWith('#fps')) return <HudFps demo={hash === '#fps-demo'} />
  if (hash.startsWith('#rec/')) return <IndicadorRec desde={Number(hash.slice(5)) || Date.now()} />
  if (hash.startsWith('#aviso')) return <Aviso key={hash} texto={decodeURIComponent(hash.replace(/^#aviso\/?/, ''))} />
  return <Painel demo={hash === '#demo'} />
}

const CHAVE_POS = (id: string) => `zenith:overlay:pos:${id}`
const CHAVE_REC = (id: string) => `zenith:overlay:rec:${id}`

/** Painel arrastável pelo cabeçalho (cursor grab), posição e recolhido guardados no localStorage. */
function PainelMovel({ id, largura, padrao, reiniciar, icone, titulo, extra, children }: {
  id: string; largura: number; padrao: () => Pos; reiniciar: number
  icone: ReactNode; titulo: string; extra?: ReactNode; children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<Pos>(() => limitarPosicao(lerPosicaoGuardada(localStorage.getItem(CHAVE_POS(id))) ?? padrao(), { w: largura, h: 200 }, { w: innerWidth, h: innerHeight }))
  const [recolhido, setRecolhido] = useState(() => localStorage.getItem(CHAVE_REC(id)) === '1')
  const arrasto = useRef<{ dx: number; dy: number; x0: number; y0: number; moveu: boolean } | null>(null)

  useEffect(() => {
    if (reiniciar === 0) return
    localStorage.removeItem(CHAVE_POS(id)); localStorage.removeItem(CHAVE_REC(id))
    setPos(limitarPosicao(padrao(), { w: largura, h: 200 }, { w: innerWidth, h: innerHeight }))
    setRecolhido(false)
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reiniciar])

  const tamanho = () => ({ w: ref.current?.offsetWidth ?? largura, h: ref.current?.offsetHeight ?? 200 })
  const aoApertar = (e: React.PointerEvent<HTMLHeadingElement>) => {
    if (e.button !== 0) return
    try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* sem captura: segue pelos eventos do título */ }
    arrasto.current = { dx: e.clientX - pos.x, dy: e.clientY - pos.y, x0: e.clientX, y0: e.clientY, moveu: false }
  }
  const aoMover = (e: React.PointerEvent<HTMLHeadingElement>) => {
    const a = arrasto.current
    if (!a) return
    if (e.buttons === 0) { arrasto.current = null; return } // soltou fora (evento perdido): não fica arrastando sozinho
    if (!a.moveu && Math.hypot(e.clientX - a.x0, e.clientY - a.y0) < 4) return
    a.moveu = true
    setPos(limitarPosicao({ x: e.clientX - a.dx, y: e.clientY - a.dy }, tamanho(), { w: innerWidth, h: innerHeight }))
  }
  const aoSoltar = (e: React.PointerEvent<HTMLHeadingElement>) => {
    const a = arrasto.current
    arrasto.current = null
    if (!a) return
    if (a.moveu) {
      const p = limitarPosicao({ x: e.clientX - a.dx, y: e.clientY - a.dy }, tamanho(), { w: innerWidth, h: innerHeight })
      setPos(p)
      localStorage.setItem(CHAVE_POS(id), JSON.stringify(p))
    } else {
      setRecolhido((r) => { localStorage.setItem(CHAVE_REC(id), r ? '0' : '1'); return !r })
    }
  }

  return (
    <div ref={ref} className="overlay-painel" style={{ left: pos.x, top: pos.y, width: largura }}>
      <h4 className="arrastavel" style={recolhido ? { marginBottom: 0 } : undefined} title="Arraste para mover; clique para recolher"
        onPointerDown={aoApertar} onPointerMove={aoMover} onPointerUp={aoSoltar} onPointerCancel={() => { arrasto.current = null }}>
        {icone}{titulo}{extra}
      </h4>
      {!recolhido && children}
    </div>
  )
}

function IndicadorRec({ desde }: { desde: number }) {
  const [agora, setAgora] = useState(Date.now())
  useEffect(() => {
    const t = setInterval(() => setAgora(Date.now()), 500)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.floor((agora - desde) / 1000))
  const mm = String(Math.floor(s / 60)).padStart(2, '0')
  const ss = String(s % 60).padStart(2, '0')
  return (
    <div className="rec-indicador"><span className="rec-ponto" />Gravando {mm}:{ss}</div>
  )
}

function Aviso({ texto }: { texto: string }) {
  return (
    <div className="aviso-overlay"><div><I.Check />{texto}</div></div>
  )
}

function Painel({ demo }: { demo: boolean }) {
  const agora = useAgora()
  const ativas = useSessoesAtivas()
  const sessao = demo ? SESSAO_DEMO : [...ativas].sort((a, b) => b.inicio - a.inicio)[0]
  const [conq, setConq] = useState<ConquistaUI[]>(demo ? CONQ_DEMO : [])
  const [obs, setObs] = useState<EstadoObs | null>(demo ? OBS_DEMO : null)
  const [atalhos, setAtalhos] = useState<AtalhosOverlay>(ATALHOS_PADRAO)
  const [msg, setMsg] = useState<{ tipo: 'erro' | 'ok'; texto: string } | null>(null)
  const [nota, setNota] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [reiniciar, setReiniciar] = useState(0)
  const jogoId = sessao?.jogoId

  const recarregar = useCallback(async () => {
    const z = api()
    if (!z || demo) return
    setMsg(null)
    z.overlay.atalhos().then(setAtalhos).catch(() => undefined)
    z.obs.estado().then(setObs).catch(() => undefined)
    const ativasAgora = await z.sessoes.ativas()
    const atual = [...ativasAgora].sort((a, b) => b.inicio - a.inicio)[0]
    setConq(atual ? await z.conquistas.doJogo(atual.jogoId) : [])
  }, [demo])

  useEffect(() => {
    void recarregar()
    const z = api()
    if (!z) return
    const sair = [z.overlay.aoMostrar(() => void recarregar()), z.obs.aoMudar(setObs)]
    return () => sair.forEach((f) => f?.())
  }, [recarregar])

  // conquistas também mudam quando a sessão muda
  useEffect(() => {
    if (demo || !jogoId) { if (!demo) setConq([]); return }
    api()?.conquistas.doJogo(jogoId).then(setConq).catch(() => undefined)
  }, [jogoId, demo])

  useEffect(() => {
    const tecla = (e: KeyboardEvent) => { if (e.key === 'Escape') api()?.overlay.fechar() }
    window.addEventListener('keydown', tecla)
    return () => window.removeEventListener('keydown', tecla)
  }, [])

  // Cursor virtual (entradaOverlay.ts): o jogo prende o cursor real, então o main manda a posição e a gente desenha a seta.
  const [cursor, setCursor] = useState<{ ativo: boolean; x: number; y: number }>({ ativo: false, x: 0, y: 0 })
  useEffect(() => api()?.overlay.aoCursor(setCursor), [])

  const feitas = useMemo(() => conq.filter((c) => c.desbloqueadaEm), [conq])
  const proximas = useMemo(
    () => conq.filter((c) => !c.desbloqueadaEm).sort((a, b) => (b.pct ?? -1) - (a.pct ?? -1)).slice(0, 4),
    [conq]
  )
  const recentes = useMemo(() => [...feitas].sort((a, b) => (b.desbloqueadaEm ?? 0) - (a.desbloqueadaEm ?? 0)).slice(0, 3), [feitas])
  const pct = conq.length ? (feitas.length / conq.length) * 100 : 0

  const tempoSessao = sessao ? formatarDuracao(agora - sessao.inicio) : ''
  const gravando = !!obs?.gravando
  const tempoGravando = gravando && obs?.gravandoDesde ? formatarDuracao(agora - obs.gravandoDesde) : ''

  const acao = async (f: () => Promise<{ ok: boolean; erro?: string; arquivo?: string }> | undefined, okTexto: string) => {
    if (demo || ocupado) return
    setOcupado(true)
    try {
      const r = await f()
      setMsg(r ? (r.ok ? { tipo: 'ok', texto: okTexto } : { tipo: 'erro', texto: r.erro || 'Não deu certo' }) : null)
    } catch (e) {
      setMsg({ tipo: 'erro', texto: e instanceof Error ? e.message : 'Não deu certo' })
    }
    setOcupado(false)
  }

  const salvarNota = async () => {
    if (!jogoId || !nota.trim() || demo) return
    await api()?.notas.adicionar(jogoId, nota)
    setNota('')
    setMsg({ tipo: 'ok', texto: 'Nota salva' })
    ;(document.activeElement as HTMLElement | null)?.blur?.()
  }

  const statusObs = !obs ? '' : obs.motor === 'zenith' ? (!obs.ffmpeg ? 'Gravador não baixado' : obs.replayLigado ? 'Replay ligado' : 'Gravador pronto') : !obs.instalado ? 'OBS não instalado' : obs.conectado ? 'OBS conectado' : obs.aberto ? 'OBS sem conexão' : 'OBS fechado'
  const minutoNota = sessao ? tempoSessao : ''

  return (
    <div className={`overlay-raiz ${cursor.ativo ? 'sem-cursor' : ''}`}>
      {demo && <div className="overlay-jogo-falso" />}
      <div className="overlay-veu" />

      <div className="overlay-topo">
        <div className="marca"><img src={LOGO} alt="" />ZENITH</div>
        <div className="sep" />
        <div className="jogo-aberto"><b>{sessao ? sessao.nome : 'Nenhum jogo aberto'}</b></div>
        {sessao && <div className="relogio"><I.Relogio width={14} height={14} style={{ verticalAlign: -2, marginRight: 6 }} />Sessão {tempoSessao}</div>}
        <div className="sep" />
        <button className="botao-organizar" onClick={() => setReiniciar((n) => n + 1)} title="Volta os painéis para o lugar padrão">Organizar</button>
        <div className="sep" />
        <div className="relogio">{new Date(agora).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</div>
      </div>

      <PainelMovel id="conquistas" largura={400} reiniciar={reiniciar} padrao={() => ({ x: 40, y: 100 })}
        icone={<I.Trofeu width={14} height={14} />} titulo="Conquistas"
        extra={sessao && conq.length > 0 ? <span className="extra">{feitas.length} / {conq.length}</span> : undefined}>
        {!sessao ? (
          <p className="vazio-txt">Abra um jogo para ver as conquistas dele aqui.</p>
        ) : conq.length === 0 ? (
          <p className="vazio-txt">Este jogo não tem conquistas sincronizadas.</p>
        ) : (
          <>
            <Progresso pct={pct} />
            <h5>Próximas</h5>
            {proximas.length === 0 && <p className="vazio-txt">Todas feitas. Parabéns!</p>}
            {proximas.map((c) => <LinhaOverlay key={c.apiNome} c={c} />)}
            {recentes.length > 0 && <h5>Recentes</h5>}
            {recentes.map((c) => <LinhaOverlay key={c.apiNome} c={c} />)}
          </>
        )}
      </PainelMovel>

      <PainelMovel id="captura" largura={380} reiniciar={reiniciar} padrao={() => ({ x: innerWidth - 420, y: 100 })}
        icone={<I.Gravar width={14} height={14} />} titulo="Captura"
        extra={<span className="extra" style={{ color: obs?.conectado ? 'var(--azul-claro)' : 'var(--texto-3)' }}>{statusObs}</span>}>
        <div className="linha-botoes">
          <button className={`botao-gravar ${gravando ? 'gravando' : ''}`} disabled={ocupado}
            onClick={() => acao(() => (gravando ? api()?.obs.parar() : api()?.obs.gravar()), gravando ? 'Gravação salva' : 'Gravando')}>
            <I.Gravar />{gravando ? 'Parar' : 'Gravar'}
            {gravando && <span className="tempo-gravando">{tempoGravando}</span>}
            <kbd>{atalhos.gravar}</kbd>
          </button>
          <button className="botao-gravar" disabled={ocupado} onClick={() => acao(() => api()?.obs.salvarReplay(), 'Replay salvo')}>
            <I.Rebobinar />Últimos {obs?.replaySegundos ?? 30} s<kbd>{atalhos.replay}</kbd>
          </button>
          <button className="botao-gravar" disabled={ocupado} onClick={() => acao(() => api()?.obs.print(), 'Print salvo')}>
            <I.Camera />Print<kbd>{atalhos.print}</kbd>
          </button>
        </div>
        {msg && <p className={msg.tipo === 'erro' ? 'erro-linha' : 'ok-linha'}>{msg.texto}</p>}
        {!msg && obs?.erro && <p className="erro-linha">{obs.erro}</p>}
      </PainelMovel>

      <PainelMovel id="nota" largura={380} reiniciar={reiniciar} padrao={() => ({ x: innerWidth - 420, y: 292 })}
        icone={<I.Nota width={14} height={14} />} titulo="Nota rápida">
        {!sessao ? (
          <p className="vazio-txt">Abra um jogo para anotar algo sobre ele.</p>
        ) : (
          <>
            <textarea className="notas-area" style={{ minHeight: 110 }} value={nota} onChange={(e) => setNota(e.target.value)}
              placeholder="Anote algo sobre este momento do jogo…" />
            <div className="nota-acoes">
              <small className="nota-dica">Clique na caixa e digite; o jogo não recebe as teclas.</small>
              <button className="botao primario" disabled={!nota.trim()} onClick={salvarNota}>Salvar com a hora ({minutoNota})</button>
            </div>
          </>
        )}
      </PainelMovel>

      <div className="dica-atalho">
        <div className="linha"><Teclas acel={atalhos.overlay} /> fecha o overlay e volta ao jogo (ou Esc)</div>
        <small>Em tela cheia exclusiva o overlay não aparece: use o jogo em janela sem bordas.</small>
      </div>
      {cursor.ativo && <CursorVirtual x={cursor.x} y={cursor.y} />}
    </div>
  )
}

/** Seta própria do Zenith, sempre por cima e sem pegar cliques. A ponta fica exatamente em (x, y). */
function CursorVirtual({ x, y }: { x: number; y: number }) {
  return (
    <svg className="cursor-virtual" width="22" height="26" viewBox="0 0 22 26" style={{ transform: `translate(${x}px, ${y}px)` }} aria-hidden="true">
      <path d="M1.5 1.5 L1.5 19.5 L6.2 15.2 L9.6 23 L13 21.5 L9.7 13.9 L16.2 13.6 Z" fill="#f4f7fb" stroke="#0b0d11" strokeWidth="1.6" strokeLinejoin="round" />
    </svg>
  )
}

function Teclas({ acel }: { acel: string }) {
  return <>{acel.split('+').map((t, i) => <span key={i}>{i > 0 && '+'}<kbd>{t}</kbd></span>)}</>
}

function LinhaOverlay({ c }: { c: ConquistaUI }) {
  const secreta = c.oculta && !c.desbloqueadaEm
  return (
    <div className="conquista">
      <IconeConquistaReal c={c} tamanho={36} />
      <div className="txt">
        <b>{secreta ? 'Conquista secreta' : c.nome}</b>
        {!secreta && c.descricao && <small>{c.descricao}</small>}
      </div>
      {c.pct != null && <div className="lado"><small>{c.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</small></div>}
    </div>
  )
}
