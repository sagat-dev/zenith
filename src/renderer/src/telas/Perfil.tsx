import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import './perfil.css'
import * as I from '../components/Icones'
import { AvatarPerfil } from '../components/PerfilMini'
import { Capa, Toast } from '../components/Base'
import { api, formatarMinutos, quandoFoi, useAviso } from '../estado'
import { MAX_FRASE, MAX_NOME, MAX_VITRINE, type ConquistaVitrine, type ItemVitrine, type ItensVitrine, type PerfilCompleto, type PerfilParcial } from '../../../compartilhado/perfilTipos'
import type { JogoUI } from '../../../compartilhado/tipos'

const msgErro = (e: unknown): string => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Não deu certo.')
const abrirJogo = (id: string) => (location.hash = `jogo/${encodeURIComponent(id)}`)
const horas = (min: number) => Math.round(min / 60).toLocaleString('pt-BR')

/* Texto editável no lugar: dois cliques ou lápis; Enter salva, Esc cancela. */
function CampoInline({ valor, padrao, max, rotulo, classe, onSalvar }: { valor: string; padrao: string; max: number; rotulo: string; classe: string; onSalvar: (v: string) => Promise<boolean> }) {
  const [editando, setEditando] = useState(false)
  const [rascunho, setRascunho] = useState(valor)
  const input = useRef<HTMLInputElement>(null)
  const fechando = useRef(false)
  useEffect(() => {
    if (editando) {
      fechando.current = false
      input.current?.focus()
      input.current?.select()
    }
  }, [editando])
  const abrir = () => {
    setRascunho(valor)
    setEditando(true)
  }
  const salvar = async () => {
    if (fechando.current) return
    fechando.current = true
    const novo = rascunho.trim()
    if (novo === valor.trim()) return setEditando(false)
    const ok = await onSalvar(novo)
    if (ok) setEditando(false)
    else fechando.current = false
  }
  if (editando) {
    return (
      <input
        ref={input}
        className={`${classe} campo-inline`}
        aria-label={rotulo}
        value={rascunho}
        maxLength={max}
        placeholder={padrao}
        spellCheck={false}
        onChange={(e) => setRascunho(e.target.value)}
        onBlur={() => void salvar()}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            void salvar()
          } else if (e.key === 'Escape') {
            e.preventDefault()
            fechando.current = true
            setEditando(false)
          }
        }}
      />
    )
  }
  return (
    <div className={`${classe} inline-leitura`} onDoubleClick={abrir}>
      <span className={valor ? '' : 'inline-padrao'}>{valor || padrao}</span>
      <button className="lapis" aria-label={`Editar: ${rotulo}`} title="Editar (ou dois cliques)" onClick={abrir}><I.Nota /></button>
    </div>
  )
}

/* Painel de escolha (favorito, vitrine): busca + lista. */
type Modo = 'favorito' | 'vitrine'
function Seletor({ modo, itens, vitrine, favoritoId, onFechar, onJogo, onItemVitrine }: {
  modo: Modo
  itens: ItensVitrine | null
  vitrine: ItemVitrine[]
  favoritoId: string | null
  onFechar: () => void
  onJogo: (j: JogoUI) => void
  onItemVitrine: (i: ItemVitrine) => void
}) {
  const [busca, setBusca] = useState('')
  const [aba, setAba] = useState<'jogo' | 'conquista'>('jogo')
  const campo = useRef<HTMLInputElement>(null)
  const painel = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const anterior = document.activeElement as HTMLElement | null
    campo.current?.focus()
    return () => anterior?.focus?.()
  }, [])
  const q = busca.trim().toLocaleLowerCase('pt-BR')
  // Mais jogados primeiro: é de onde sai o favorito.
  const jogos = useMemo(() => (itens?.jogos ?? []).filter((j) => !q || j.nome.toLocaleLowerCase('pt-BR').includes(q)).sort((a, b) => b.minutos - a.minutos || a.nome.localeCompare(b.nome, 'pt-BR')).slice(0, 150), [itens, q])
  const conquistas = useMemo(
    () => (itens?.conquistas ?? []).filter((c) => !q || c.nome.toLocaleLowerCase('pt-BR').includes(q) || c.jogoNome.toLocaleLowerCase('pt-BR').includes(q)).slice(0, 150),
    [itens, q]
  )
  const naVitrine = new Set(vitrine.map((v) => `${v.tipo}:${v.id}`))
  const cheia = vitrine.length >= MAX_VITRINE
  const mostrarConq = modo === 'vitrine' && aba === 'conquista'
  // Portal no body: um ancestral da página vira o bloco de contenção do position:fixed e o seletor ia parar ~5000 px abaixo.
  return createPortal(
    <div className="perfil-fundo-modal" onMouseDown={(e) => e.target === e.currentTarget && onFechar()}>
      <div
        ref={painel}
        className="perfil-modal"
        role="dialog"
        aria-modal="true"
        aria-label={modo === 'favorito' ? 'Escolher o jogo favorito' : 'Escolher itens da vitrine'}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation()
            onFechar()
          }
          if (e.key === 'Tab') {
            const f = painel.current?.querySelectorAll<HTMLElement>('button:not(:disabled), input')
            if (!f?.length) return
            const primeiro = f[0]
            const ultimo = f[f.length - 1]
            if (e.shiftKey && document.activeElement === primeiro) (e.preventDefault(), ultimo.focus())
            else if (!e.shiftKey && document.activeElement === ultimo) (e.preventDefault(), primeiro.focus())
          }
        }}
      >
        <header>
          <h2>{modo === 'favorito' ? 'Jogo favorito' : 'Vitrine'}</h2>
          {modo === 'vitrine' && <span className="contador">{vitrine.length} de {MAX_VITRINE}</span>}
          <button className="botao-icone" aria-label="Fechar" onClick={onFechar}><I.Fechar width={12} height={12} /></button>
        </header>
        <label className="busca">
          <I.Lupa width={14} height={14} />
          <input ref={campo} aria-label="Buscar" autoComplete="off" spellCheck={false} placeholder={mostrarConq ? 'Buscar conquista ou jogo' : 'Buscar jogo'} value={busca} onChange={(e) => setBusca(e.target.value)} />
        </label>
        {modo === 'vitrine' && (
          <div className="abas-perfil" role="tablist">
            <button role="tab" aria-selected={aba === 'jogo'} className={aba === 'jogo' ? 'ativa' : ''} onClick={() => setAba('jogo')}>Jogos</button>
            <button role="tab" aria-selected={aba === 'conquista'} className={aba === 'conquista' ? 'ativa' : ''} onClick={() => setAba('conquista')}>Conquistas</button>
          </div>
        )}
        <div className="lista-escolha">
          {!itens && <div className="vazio pequeno"><span>Carregando…</span></div>}
          {itens && !mostrarConq && jogos.length === 0 && <div className="vazio pequeno"><span>Nenhum jogo encontrado.</span></div>}
          {itens && mostrarConq && conquistas.length === 0 && <div className="vazio pequeno"><span>{itens.conquistas.length ? 'Nenhuma conquista encontrada.' : 'Ainda não há conquistas desbloqueadas.'}</span></div>}
          {!mostrarConq &&
            jogos.map((j) => {
              const marcado = modo === 'favorito' ? j.id === favoritoId : naVitrine.has(`jogo:${j.id}`)
              return (
                <button key={j.id} className={`item-escolha ${marcado ? 'marcado' : ''}`} disabled={modo === 'vitrine' && cheia && !marcado} aria-pressed={marcado} onClick={() => (modo === 'favorito' ? onJogo(j) : onItemVitrine({ tipo: 'jogo', id: j.id }))}>
                  <span className="mini"><Capa jogo={j} /></span>
                  <span className="txt"><b>{j.nome}</b><small>{formatarMinutos(j.minutos)}</small></span>
                  {marcado && <I.Check width={14} height={14} />}
                </button>
              )
            })}
          {mostrarConq &&
            conquistas.map((c) => {
              const marcado = naVitrine.has(`conquista:${c.id}`)
              return (
                <button key={c.id} className={`item-escolha ${marcado ? 'marcado' : ''}`} disabled={cheia && !marcado} aria-pressed={marcado} onClick={() => onItemVitrine({ tipo: 'conquista', id: c.id })}>
                  <IconeConquista c={c} />
                  <span className="txt"><b>{c.nome}</b><small>{c.jogoNome}{c.pct != null ? ` · ${c.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% dos jogadores` : ''}</small></span>
                  {marcado && <I.Check width={14} height={14} />}
                </button>
              )
            })}
        </div>
        {itens && (mostrarConq ? conquistas.length : jogos.length) >= 150 && <p className="dica-lista">Mostrando os 150 primeiros. Busque pelo nome do jogo ou da conquista para achar o resto.</p>}
        <footer>
          {modo === 'favorito' && favoritoId && <button className="botao fantasma" onClick={() => onJogo({ id: '' } as JogoUI)}>Tirar o favorito</button>}
          <button className="botao primario" onClick={onFechar}>Pronto</button>
        </footer>
      </div>
    </div>,
    document.body
  )
}

function IconeConquista({ c, grande = false }: { c: ConquistaVitrine; grande?: boolean }) {
  const [quebrou, setQuebrou] = useState(false)
  if (c.icone && !quebrou) return <img className={`icone-conq-perfil ${grande ? 'grande' : ''}`} src={c.icone} alt="" referrerPolicy="no-referrer" onError={() => setQuebrou(true)} />
  return <span className={`icone-conq-perfil ${grande ? 'grande' : ''}`}><I.Trofeu /></span>
}

export function Perfil({ jogos }: { jogos: JogoUI[] }) {
  const [p, setP] = useState<PerfilCompleto | null>(null)
  const [erro, setErro] = useState('')
  const [aviso, setAviso] = useAviso()
  const [seletor, setSeletor] = useState<Modo | null>(null)
  const [itens, setItens] = useState<ItensVitrine | null>(null)
  const [menuBanner, setMenuBanner] = useState(false)
  const [gerando, setGerando] = useState(false)
  const seq = useRef(0)

  const carregar = useCallback(async () => {
    const z = api()
    const minha = ++seq.current
    if (!z) return setErro('Sem conexão com o aplicativo.')
    try {
      const r = await z.perfil.ler()
      if (minha === seq.current) {
        setP(r)
        setErro('')
      }
    } catch (e) {
      if (minha === seq.current) setErro(msgErro(e))
    }
  }, [])
  useEffect(() => {
    void carregar()
  }, [carregar, jogos])
  useEffect(() => api()?.perfil.aoMudar(() => void carregar()), [carregar])

  const salvar = useCallback(
    async (parcial: PerfilParcial): Promise<boolean> => {
      try {
        const r = await api()?.perfil.salvar(parcial)
        if (!r?.ok) {
          setAviso(r?.erro ?? 'Não deu para salvar o perfil.')
          return false
        }
        return true
      } catch (e) {
        setAviso(msgErro(e))
        return false
      }
    },
    [setAviso]
  )
  const imagem = async (tipo: 'avatar' | 'banner') => {
    setMenuBanner(false)
    try {
      const r = await api()?.perfil.escolherImagem(tipo)
      if (r && !r.ok) setAviso(r.erro ?? 'Não deu para usar essa imagem.')
    } catch (e) {
      setAviso(msgErro(e))
    }
  }
  const abrirSeletor = async (modo: Modo) => {
    setSeletor(modo)
    setItens(null)
    try {
      setItens((await api()?.perfil.buscarItensVitrine()) ?? { conquistas: [], jogos: [] })
    } catch (e) {
      setAviso(msgErro(e))
      setSeletor(null)
    }
  }
  const gerarCartao = async () => {
    setGerando(true)
    try {
      const r = await api()?.perfil.cartao()
      setAviso(r?.ok ? 'Cartão copiado e salvo em Imagens\\Zenith' : (r?.erro ?? 'Não deu para gerar o cartão.'))
    } catch (e) {
      setAviso(msgErro(e))
    } finally {
      setGerando(false)
    }
  }
  const alternarVitrine = (item: ItemVitrine) => {
    if (!p) return
    const atual: ItemVitrine[] = p.vitrine.map((v) => ({ tipo: v.tipo, id: v.id }))
    const existe = atual.some((v) => v.tipo === item.tipo && v.id === item.id)
    const novo = existe ? atual.filter((v) => !(v.tipo === item.tipo && v.id === item.id)) : [...atual, item]
    void salvar({ vitrine: novo })
  }

  if (!p) {
    return (
      <div className="pagina perfil">
        <div className="cabecalho"><div><h1>Meu perfil</h1></div></div>
        {erro ? <div className="vazio"><b>Não deu para abrir o perfil</b><span>{erro}</span><button className="botao" onClick={() => void carregar()}>Tentar de novo</button></div> : <div className="carregando-bloco">Carregando…</div>}
      </div>
    )
  }
  const r = p.resumo
  const vazios = Math.max(0, MAX_VITRINE - p.vitrine.length)
  return (
    <div className="pagina perfil">
      <div className="perfil-heroi">
        <div className="banner" aria-hidden="true">
          {p.bannerUrl ? <img src={p.bannerUrl} alt="" draggable={false} /> : p.bannerJogo ? <Capa jogo={p.bannerJogo} tipo="heroi" /> : <div className="banner-vazio" />}
        </div>
        <div className="banner-acoes">
          <div className="menu-banner">
            <button className="botao fantasma" aria-haspopup="menu" aria-expanded={menuBanner} onClick={() => setMenuBanner((v) => !v)}><I.Imagem />Banner</button>
            {menuBanner && (
              <div className="menu-flutuante" role="menu" onMouseLeave={() => setMenuBanner(false)}>
                <button role="menuitem" onClick={() => void imagem('banner')}>Escolher uma imagem</button>
                <button role="menuitem" disabled={!p.favorito} onClick={() => { setMenuBanner(false); if (p.favorito) void salvar({ banner: p.favorito.id }) }}>Usar o herói do jogo favorito</button>
                <button role="menuitem" disabled={!p.bannerUrl && !p.bannerJogo} onClick={() => { setMenuBanner(false); void salvar({ banner: null }) }}>Remover o banner</button>
              </div>
            )}
          </div>
          <button className="botao primario" disabled={gerando} onClick={() => void gerarCartao()}>
            {gerando ? <I.Sincronizar className="girando" /> : <I.Camera />}
            {gerando ? 'Gerando…' : 'Gerar cartão'}
          </button>
        </div>
        <div className="identidade">
          <div className="avatar-bloco">
            <button className="avatar-troca" aria-label="Trocar o avatar" title="Trocar o avatar" onClick={() => void imagem('avatar')}>
              <AvatarPerfil src={p.avatar} nome={p.nome} className="grande" />
              <span className="avatar-dica"><I.Imagem />Trocar</span>
            </button>
            {p.avatarProprio && <button className="avatar-remover" aria-label="Voltar ao avatar da loja" title="Voltar ao avatar da loja" onClick={() => void salvar({ avatarArquivo: null })}><I.Fechar width={10} height={10} /></button>}
          </div>
          <div className="textos">
            <CampoInline classe="perfil-nome" rotulo="Nome" valor={p.nomePadrao ? '' : p.nome} padrao={p.nome} max={MAX_NOME} onSalvar={(v) => salvar({ nome: v })} />
            <CampoInline classe="perfil-frase" rotulo="Frase" valor={p.frase} padrao="Escreva uma frase curta" max={MAX_FRASE} onSalvar={(v) => salvar({ frase: v })} />
          </div>
        </div>
      </div>

      <div className="perfil-numeros" role="list">
        <div role="listitem"><b>{horas(r.minutos)}<span>h</span></b><small>jogadas</small></div>
        <div role="listitem"><b>{r.jogos.toLocaleString('pt-BR')}</b><small>jogos</small></div>
        <div role="listitem"><b>{r.jogos100.toLocaleString('pt-BR')}</b><small>jogos a 100%</small></div>
        <div role="listitem"><b>{r.conquistas.toLocaleString('pt-BR')}</b><small>conquistas</small></div>
        <div role="listitem"><b>{r.sequenciaAtual}<span>{r.sequenciaAtual === 1 ? 'dia' : 'dias'}</span></b><small>sequência · maior {r.sequenciaMaior}</small></div>
      </div>

      <div className="perfil-destaques">
        <p>
          <small>Conquista mais rara</small>
          {r.conquistaRara ? <span><b>{r.conquistaRara.nome}</b> em {r.conquistaRara.jogoNome}{r.conquistaRara.pct != null ? ` · ${r.conquistaRara.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}% dos jogadores` : ''}</span> : <span className="apagado">Nenhuma ainda</span>}
        </p>
        <p>
          <small>Mais jogado</small>
          {r.maisJogado ? <button className="link" onClick={() => abrirJogo(r.maisJogado!.id)}><b>{r.maisJogado.nome}</b> · {formatarMinutos(r.maisJogado.minutos)}</button> : <span className="apagado">Nenhum ainda</span>}
        </p>
      </div>

      <div className="perfil-colunas">
        <section aria-labelledby="t-fav">
          <h3 id="t-fav">Jogo favorito</h3>
          {p.favorito ? (
            <div className="favorito">
              <button className="capa-fav" aria-label={`Abrir ${p.favorito.nome}`} onClick={() => abrirJogo(p.favorito!.id)}><Capa jogo={p.favorito} /></button>
              <b>{p.favorito.nome}</b>
              <small>{formatarMinutos(p.favorito.minutos)}</small>
              <button className="botao fantasma" onClick={() => void abrirSeletor('favorito')}>Trocar</button>
            </div>
          ) : (
            <button className="slot-vazio fav" onClick={() => void abrirSeletor('favorito')}><I.Mais />Escolher</button>
          )}
        </section>

        <section aria-labelledby="t-vit">
          <h3 id="t-vit">Vitrine<button className="botao fantasma" onClick={() => void abrirSeletor('vitrine')}>{p.vitrine.length ? 'Editar' : 'Montar'}</button></h3>
          <div className="vitrine">
            {p.vitrine.map((it) => (
              <div className={`slot ${it.tipo}`} key={`${it.tipo}:${it.id}`}>
                {it.tipo === 'jogo' ? (
                  <button className="slot-corpo" aria-label={`Abrir ${it.jogo.nome}`} onClick={() => abrirJogo(it.jogo.id)}>
                    <Capa jogo={it.jogo} />
                    <span className="rotulo"><b>{it.jogo.nome}</b><small>{formatarMinutos(it.jogo.minutos)}</small></span>
                  </button>
                ) : (
                  <div className="slot-corpo conq">
                    <IconeConquista c={it.conquista} grande />
                    <b>{it.conquista.nome}</b>
                    <small>{it.conquista.jogoNome}{it.conquista.pct != null ? ` · ${it.conquista.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%` : ''}</small>
                  </div>
                )}
                <button className="tirar" aria-label="Tirar da vitrine" title="Tirar da vitrine" onClick={() => alternarVitrine({ tipo: it.tipo, id: it.id })}><I.Fechar width={10} height={10} /></button>
              </div>
            ))}
            {Array.from({ length: vazios }, (_, i) => (
              <button className="slot-vazio" key={`v${i}`} onClick={() => void abrirSeletor('vitrine')}><I.Mais />Adicionar</button>
            ))}
          </div>
        </section>
      </div>

      <section className="perfil-recentes" aria-labelledby="t-rec">
        <h3 id="t-rec">Jogando recentemente</h3>
        {r.recentes.length === 0 ? (
          <div className="vazio pequeno"><span>Os jogos que você abrir aparecem aqui.</span></div>
        ) : (
          <div className="lista-recentes">
            {r.recentes.map((j) => (
              <button key={j.id} className="linha-recente" onClick={() => abrirJogo(j.id)}>
                <span className="mini"><Capa jogo={j} /></span>
                <span className="txt"><b>{j.nome}</b><small>{j.ultimaVez ? quandoFoi(j.ultimaVez) : ''} · {formatarMinutos(j.minutos)}</small></span>
              </button>
            ))}
          </div>
        )}
      </section>

      {seletor && (
        <Seletor
          modo={seletor}
          itens={itens}
          vitrine={p.vitrine.map((v) => ({ tipo: v.tipo, id: v.id }))}
          favoritoId={p.favorito?.id ?? null}
          onFechar={() => setSeletor(null)}
          onJogo={(j) => {
            void salvar({ jogoFav: j.id || null })
            setSeletor(null)
          }}
          onItemVitrine={alternarVitrine}
        />
      )}
      <Toast texto={aviso} />
    </div>
  )
}
