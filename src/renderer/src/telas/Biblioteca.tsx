import { memo, useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useState } from 'react'
import * as I from '../components/Icones'
import { CampoBusca, Capa, Progresso, Selo, Toast } from '../components/Base'
import { LOJAS, STATUS, type Loja, type Status } from '../dados'
import { api, formatarMinutos, msgErro, plural, quandoFoi, useAviso } from '../estado'
import type { JogoUI, SessaoAtiva } from '../../../compartilhado/tipos'

type Ordem = 'recentes' | 'nome' | 'tempo' | 'conquistas'
const ORDENS: Record<Ordem, string> = { recentes: 'Jogados recentemente', nome: 'Nome (A–Z)', tempo: 'Horas jogadas', conquistas: 'Progresso de conquistas' }
type Posse = 'todos' | 'instalados' | 'fora'
const ABAS: { id: Status | 'todos'; nome: string; Ic: typeof I.Grade4 }[] = [
  { id: 'todos', nome: 'Todos', Ic: I.Grade4 },
  { id: 'jogando', nome: 'Jogando', Ic: I.Controle },
  { id: 'backlog', nome: 'Backlog', Ic: I.Pilha },
  { id: 'zerado', nome: 'Zerado', Ic: I.Bandeira },
  { id: 'completo', nome: '100%', Ic: I.Estrela4 }
]
const lerPref = <T extends string>(k: string, padrao: T, validos: readonly T[]): T => {
  const v = localStorage.getItem('zenith:' + k) as T | null
  return v !== null && validos.includes(v) ? v : padrao
}
const POSSES: readonly Posse[] = ['todos', 'instalados', 'fora']

// Filtro, "ver ocultos" e rolagem sobrevivem a abrir um jogo e voltar (a tela é desmontada ao navegar).
const memoria = { filtro: 'todos' as Status | 'todos', verOcultos: false, scroll: 0 }

interface CartaoProps {
  j: JogoUI
  jogando: boolean
  abrir: (id: string) => void
  jogar: (j: JogoUI) => void
}

/** Cartão da grade: div com um botão na capa (abre a página) e um botão de jogar irmão, sem botão dentro de botão. */
const CartaoJogo = memo(function CartaoJogo({ j, jogando, abrir, jogar }: CartaoProps) {
  const aba = j.status !== 'backlog' ? ABAS.find((x) => x.id === j.status) : undefined
  return (
    <div className={`cartao-jogo ${j.instalado ? '' : 'nao-instalado'} ${jogando ? 'selecionado' : ''}`} onClick={() => abrir(j.id)}>
      <div className="capa-wrap">
        <button type="button" className="capa-botao" aria-label={`Abrir ${j.nome}`}>
          <Capa jogo={j} />
          <div className="sombra-base" />
          <Selo loja={j.loja} />
          {!jogando && aba && (
            <span className={`marca-status ${j.status}`} title={aba.nome} role="img" aria-label={aba.nome}><aba.Ic /></span>
          )}
          {jogando && <span className="etiqueta-instalar" style={{ color: '#bbf7d0' }}><span className="ponto-vivo" />Jogando</span>}
          {j.instalado && !jogando && (j.conqTotal ?? 0) > 0 && (
            <div className="barra-prog"><Progresso pct={(j.conqFeitas! / j.conqTotal!) * 100} ouro={j.conqFeitas === j.conqTotal} /></div>
          )}
        </button>
        <button
          type="button"
          className={`play ${j.instalado ? '' : 'instalar'}`}
          aria-label={j.instalado ? `Jogar ${j.nome}` : j.podeInstalar ? `Instalar ${j.nome} pela ${LOJAS[j.loja].nome}` : `${j.nome} não está instalado`}
          title={j.instalado ? 'Jogar' : j.podeInstalar ? `Instalar pela ${LOJAS[j.loja].nome}` : 'Não instalado'}
          onClick={(e) => {
            e.stopPropagation()
            jogar(j)
          }}
        >
          {j.instalado ? <I.Play /> : <I.Baixar />}
        </button>
      </div>
      <div className="nome">{j.nome}</div>
      <div className="meta">
        {j.minutos > 0 && <span>{formatarMinutos(j.minutos)}</span>}
        {j.ultimaVez ? <span>{quandoFoi(j.ultimaVez)}</span> : j.minutos === 0 && <span>Nunca jogado</span>}
        {(j.conqTotal ?? 0) > 0 && <span className="conq-meta"><I.Trofeu width={11} height={11} />{j.conqFeitas}/{j.conqTotal}</span>}
      </div>
    </div>
  )
})

interface Props {
  jogos: JogoUI[] | null
  ativas: SessaoAtiva[]
  loja: Loja | null
  busca: string
  setBusca: (t: string) => void
  abrir: (id: string) => void
}

export function Biblioteca({ jogos, ativas, loja, busca, setBusca, abrir }: Props) {
  const [filtro, setFiltroEstado] = useState<Status | 'todos'>(memoria.filtro)
  const setFiltro = (f: Status | 'todos') => ((memoria.filtro = f), setFiltroEstado(f))
  const [posse, setPosseEstado] = useState<Posse>(() => lerPref('posse', 'todos', POSSES))
  const setPosse = (p: Posse) => (localStorage.setItem('zenith:posse', p), setPosseEstado(p))
  const [menuOrdem, setMenuOrdem] = useState(false)
  const [verOcultos, setVerOcultosEstado] = useState(memoria.verOcultos)
  const setVerOcultos = (v: boolean) => ((memoria.verOcultos = v), setVerOcultosEstado(v))
  const [ordem, setOrdemEstado] = useState<Ordem>(() => lerPref('ordem', 'recentes', Object.keys(ORDENS) as Ordem[]))
  const setOrdem = (o: Ordem) => (localStorage.setItem('zenith:ordem', o), setOrdemEstado(o), setMenuOrdem(false))
  const [atualizando, setAtualizando] = useState(false)
  const [aviso, setAviso] = useAviso()
  const buscaAdiada = useDeferredValue(busca)

  // restaura a rolagem de quando saiu e passa a guardá-la (o contêiner .conteudo é remontado a cada tela)
  useLayoutEffect(() => {
    const c = document.querySelector<HTMLElement>('.conteudo')
    if (!c) return
    c.scrollTop = memoria.scroll
    const f = () => (memoria.scroll = c.scrollTop)
    c.addEventListener('scroll', f, { passive: true })
    return () => c.removeEventListener('scroll', f)
  }, [])
  // se a lista ainda carregava ao montar, restaura quando chegar
  const carregou = jogos !== null
  useEffect(() => {
    const c = document.querySelector<HTMLElement>('.conteudo')
    if (c && carregou && c.scrollTop === 0 && memoria.scroll > 0) c.scrollTop = memoria.scroll
  }, [carregou])

  const lista = useMemo(() => {
    const termo = buscaAdiada.trim().toLowerCase()
    const l = (jogos ?? []).filter(
      (j) =>
        j.oculto === verOcultos &&
        (filtro === 'todos' || j.status === filtro) &&
        (posse === 'todos' || (posse === 'instalados') === j.instalado) &&
        (!loja || j.loja === loja) &&
        (!termo || j.nome.toLowerCase().includes(termo))
    )
    if (ordem === 'nome') l.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))
    if (ordem === 'tempo') l.sort((a, b) => b.minutos - a.minutos || a.nome.localeCompare(b.nome, 'pt-BR'))
    if (ordem === 'conquistas') {
      const pct = (j: JogoUI) => (j.conqTotal ? (j.conqFeitas ?? 0) / j.conqTotal : -1)
      l.sort((a, b) => pct(b) - pct(a) || a.nome.localeCompare(b.nome, 'pt-BR'))
    }
    return l
  }, [jogos, filtro, posse, loja, buscaAdiada, ordem, verOcultos])
  // contagem por status, respeitando loja/posse/busca (o número na aba é o que aparece ao clicar)
  const porStatus = useMemo(() => {
    const termo = buscaAdiada.trim().toLowerCase()
    const c: Record<string, number> = { todos: 0 }
    for (const j of jogos ?? []) {
      if (j.oculto !== verOcultos || (loja && j.loja !== loja) || (termo && !j.nome.toLowerCase().includes(termo))) continue
      if (posse !== 'todos' && (posse === 'instalados') !== j.instalado) continue
      c.todos++
      c[j.status] = (c[j.status] ?? 0) + 1
    }
    return c
  }, [jogos, loja, buscaAdiada, posse, verOcultos])
  // em "Todos", os instalados vêm numa prateleira própria antes dos outros
  const prateleiras =
    posse === 'todos'
      ? [
          { id: 'instalados', titulo: 'Instalados', jogos: lista.filter((j) => j.instalado) },
          { id: 'fora', titulo: 'Na sua conta', jogos: lista.filter((j) => !j.instalado) }
        ].filter((p) => p.jogos.length > 0)
      : [{ id: 'unica', titulo: '', jogos: lista }]
  const filtrando = filtro !== 'todos' || posse !== 'todos' || buscaAdiada.trim() !== ''
  const limparFiltros = () => {
    setFiltro('todos')
    setPosse('todos')
    setBusca('')
  }
  const nOcultos = (jogos ?? []).filter((j) => j.oculto).length

  // o cabeçalho conta só a loja escolhida na lateral (se houver)
  const visiveis = (jogos ?? []).filter((j) => !j.oculto && (!loja || j.loja === loja))
  const nLojas = new Set(visiveis.map((j) => j.loja)).size
  const minutos = visiveis.reduce((s, j) => s + j.minutos, 0)

  async function atualizar() {
    setAtualizando(true)
    try {
      const r = await api()?.biblioteca.atualizar()
      if (r) {
        const total = Object.values(r.porLoja).reduce((s, n) => s + (n ?? 0), 0)
        setAviso(`${total === 1 ? '1 jogo instalado encontrado' : `${total} jogos instalados encontrados`} em ${(r.duracaoMs / 1000).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} s.`)
      }
    } catch (e) {
      setAviso(`Não consegui atualizar as lojas: ${msgErro(e, 'erro desconhecido')}`)
    } finally {
      setAtualizando(false)
    }
  }

  async function adicionar() {
    try {
      const r = await api()?.jogo.adicionar()
      if (r) setAviso('Jogo adicionado. Abra a página dele para ajustar o nome.')
    } catch (e) {
      setAviso(`Não consegui adicionar o jogo: ${msgErro(e, 'erro desconhecido')}`)
    }
  }

  const jogar = useCallback(
    async (j: JogoUI) => {
      try {
        if (!j.instalado) {
          if (!j.podeInstalar) return setAviso(`${j.nome} não está instalado. Instale pela ${LOJAS[j.loja].nome}.`)
          const r = await api()?.jogo.instalar(j.id)
          setAviso(r?.ok ? `A ${LOJAS[j.loja].nome} vai abrir para instalar ${j.nome}. Quando terminar, ele aparece como instalado aqui.` : `Não consegui: ${r?.erro ?? 'erro desconhecido'}`)
          return
        }
        const r = await api()?.jogo.lancar(j.id)
        setAviso(r?.ok ? `Abrindo ${j.nome}…` : `Não consegui abrir: ${r?.erro ?? 'erro desconhecido'}`)
      } catch (e) {
        setAviso(`Não consegui: ${msgErro(e, 'erro desconhecido')}`)
      }
    },
    [setAviso]
  )

  return (
    <div className="pagina">
      <div className="cabecalho">
        <div>
          <h1>{loja ? LOJAS[loja].nome : 'Biblioteca'}</h1>
          <p>
            {jogos === null
              ? 'Lendo suas lojas…'
              : `${plural(visiveis.length, 'jogo', 'jogos')}${loja ? '' : ` em ${nLojas} ${nLojas === 1 ? 'loja' : 'lojas'}`}, ${minutos > 0 ? `${formatarMinutos(minutos)} de jogo` : 'sem horas registradas ainda'}`}
          </p>
        </div>
        <div className="acoes">
          <CampoBusca busca={busca} setBusca={setBusca} />
          <button className="botao" onClick={atualizar} disabled={atualizando}>
            <I.Sincronizar className={atualizando ? 'girando' : ''} />
            {atualizando ? 'Procurando…' : 'Atualizar lojas'}
          </button>
          <button className="botao primario" onClick={adicionar}><I.Mais />Adicionar jogo</button>
        </div>
      </div>

      <div className="ferramentas">
        <div className="abas" role="tablist" aria-label="Status">
          {ABAS.map(({ id, nome, Ic }) => (
            <button key={id} role="tab" aria-selected={filtro === id} className={`aba ${filtro === id ? 'ativo' : ''}`} onClick={() => setFiltro(id)}>
              <Ic />{nome}<span className="n">{porStatus[id] ?? 0}</span>
            </button>
          ))}
        </div>
        <div className="lado">
          <div className="segmentado" role="radiogroup" aria-label="Instalação">
            {([['todos', 'Todos'], ['instalados', 'Instalados'], ['fora', 'Não instalados']] as const).map(([v, t]) => (
              <button key={v} role="radio" aria-checked={posse === v} className={posse === v ? 'ativo' : ''} onClick={() => setPosse(v)}>{t}</button>
            ))}
          </div>
          {(nOcultos > 0 || verOcultos) && (
            <div className="segmentado">
              <button className={verOcultos ? 'ativo' : ''} aria-pressed={verOcultos} onClick={() => setVerOcultos(!verOcultos)} title="Jogos e programas que você escondeu">
                <I.Olho width={13} height={13} style={{ verticalAlign: -2, marginRight: 5 }} />Ocultos {nOcultos}
              </button>
            </div>
          )}
          <div className={`menu-ordem ${menuOrdem ? 'aberto' : ''}`} onBlur={(e) => !e.currentTarget.contains(e.relatedTarget) && setMenuOrdem(false)}>
            <button onClick={() => setMenuOrdem(!menuOrdem)} aria-haspopup="menu" aria-expanded={menuOrdem}>
              <I.Ordenar />{ORDENS[ordem]}
            </button>
            {menuOrdem && (
              <ul role="menu">
                {(Object.keys(ORDENS) as Ordem[]).map((o) => (
                  <li key={o}><button role="menuitem" className={ordem === o ? 'ativo' : ''} onClick={() => setOrdem(o)}>{ORDENS[o]}</button></li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>

      {jogos === null && (
        <div className="grade" aria-busy="true" aria-label="Carregando a biblioteca">
          {Array.from({ length: 18 }, (_, i) => <div key={i} className="cartao-esqueleto" />)}
        </div>
      )}

      {jogos !== null && lista.length === 0 && (
        <div className="vazio">
          <I.Biblioteca />
          <b>{filtrando ? 'Nada com esses filtros' : 'Nenhum jogo aqui ainda'}</b>
          <span>{filtrando ? (busca ? `Nada encontrado para "${busca}" com os filtros atuais.` : 'Nenhum jogo bate com o status e a instalação escolhidos.') : 'Clique em "Atualizar lojas" ou adicione um jogo à mão (ports, emuladores).'}</span>
          {filtrando && <button className="botao" style={{ marginTop: 6 }} onClick={limparFiltros}>Limpar filtros</button>}
        </div>
      )}

      {prateleiras.map((p) => (
      <section key={p.id} className={`prateleira ${p.id}`}>
        {p.titulo && <h2>{p.titulo}<span>{p.jogos.length}</span></h2>}
      <div className="grade">
        {p.jogos.map((j) => (
          <CartaoJogo key={j.id} j={j} jogando={ativas.some((a) => a.jogoId === j.id)} abrir={abrir} jogar={jogar} />
        ))}
      </div>
      </section>
      ))}
      <Toast texto={aviso} />
    </div>
  )
}
