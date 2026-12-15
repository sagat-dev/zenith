import { useEffect, useState } from 'react'
import './configuracoes.css'
import * as I from '../components/Icones'
import { CartaoObs } from '../components/CartaoObs'
import { AjustesOverlay } from '../components/AjustesOverlay'
import { AjustesFps } from '../components/AjustesFps'
import { CartaoAtualizacao } from '../components/Atualizacao'
import { api, msgErro } from '../estado'
import { Cartao, Interruptor, Linha, type Icone } from './configuracoes/Base'
import { SecaoLojas } from './configuracoes/Lojas'

const REPO = 'https://github.com/felipealbino-vibecoder/zenith'

type Secao = { id: string; nome: string; titulo: string; desc: string; Ic: Icone }

const SECOES: Secao[] = [
  { id: 'lojas', nome: 'Lojas', titulo: 'Lojas', desc: 'Contas conectadas e lojas detectadas no PC.', Ic: I.Biblioteca },
  { id: 'overlay', nome: 'Overlay e atalhos', titulo: 'Overlay e atalhos', desc: 'O painel por cima do jogo e as teclas que o controlam.', Ic: I.Overlay },
  { id: 'gravacao', nome: 'Gravação', titulo: 'Gravação', desc: 'Replay, gravação e prints dos seus jogos.', Ic: I.Gravar },
  { id: 'fps', nome: 'Contador de FPS', titulo: 'Contador de FPS', desc: 'Desempenho em tempo real durante o jogo.', Ic: I.Grafico },
  { id: 'aparencia', nome: 'Aparência e sistema', titulo: 'Aparência e sistema', desc: 'Cor de destaque e como o Zenith se comporta com o Windows.', Ic: I.Estrela4 },
  { id: 'sobre', nome: 'Sobre e atualizações', titulo: 'Sobre e atualizações', desc: 'Versão, novidades e dados do app.', Ic: I.Info }
]

type ChavePref = 'bandeja' | 'abreComWindows' | 'minimizarAoJogar'
type Prefs = { bandeja: boolean; abreComWindows: boolean; minimizarAoJogar: boolean }

function SecaoAparencia() {
  const [tema, setTema] = useState(() => document.documentElement.dataset.tema ?? 'zenite')
  const escolher = (t: string) => {
    document.documentElement.dataset.tema = t
    localStorage.setItem('zenith:tema', t)
    setTema(t)
  }
  const [pref, setPref] = useState<Prefs | null>(null)
  useEffect(() => {
    api()?.janela.preferencias().then(setPref).catch(() => undefined)
  }, [])
  const [erroPref, setErroPref] = useState('')
  const mudar = async (chave: ChavePref, valor: boolean) => {
    setErroPref('')
    try {
      const r = await api()?.janela.definirPreferencia(chave, valor)
      if (r) setPref(r)
    } catch (e) {
      setErroPref(msgErro(e))
    }
  }
  const opcao = (chave: ChavePref, titulo: string, det: string) => (
    <Linha titulo={titulo} det={det}>
      <Interruptor ligado={!!pref?.[chave]} rotulo={titulo} desligado={!pref} onClick={() => mudar(chave, !pref?.[chave])} />
    </Linha>
  )
  return (
    <>
      <Cartao Ic={I.Estrela4} nome="Aparência">
        <Linha titulo="Cor de destaque" det="Turquesa combina com a logo; azul é o original.">
          <div className="segmentado" role="radiogroup" aria-label="Cor de destaque">
            {([['zenite', 'Turquesa'], ['azul', 'Azul']] as const).map(([v, t]) => (
              <button key={v} role="radio" aria-checked={tema === v} className={tema === v ? 'ativo' : ''} onClick={() => escolher(v)}>
                <span className={`amostra-cor ${v}`} />{t}
              </button>
            ))}
          </div>
        </Linha>
      </Cartao>
      <Cartao Ic={I.Engrenagem} nome="Sistema">
        {erroPref && <div className="erro-form" role="alert">{erroPref}</div>}
        {opcao('bandeja', 'Fechar vai para a bandeja', 'O Zenith continua contando o tempo de jogo; para sair de vez, use o ícone perto do relógio.')}
        {opcao('abreComWindows', 'Abrir junto com o Windows', 'Começa escondido na bandeja.')}
        {opcao('minimizarAoJogar', 'Esconder o Zenith na bandeja quando um jogo abrir', 'Fica só a janela do jogo; o overlay, a gravação e o contador de FPS continuam funcionando.')}
      </Cartao>
    </>
  )
}

function SecaoSobre() {
  const [erro, setErro] = useState('')
  const abrir = async (fn?: () => Promise<boolean> | undefined) => {
    setErro('')
    try {
      if ((await fn?.()) === false) setErro('Não consegui abrir. O arquivo ainda pode não existir.')
    } catch (e) {
      setErro(msgErro(e))
    }
  }
  return (
    <>
      <Cartao Ic={I.Sincronizar} nome="Atualizações">
        <CartaoAtualizacao />
      </Cartao>
      <Cartao Ic={I.Info} nome="Sobre o Zenith">
        <Linha titulo="Projeto no GitHub" det="Código aberto, com os arquivos de instalação de cada versão.">
          <a className="botao" href={REPO} target="_blank" rel="noreferrer">Abrir o GitHub</a>
        </Linha>
        <Linha titulo="Histórico de mudanças" det="O que mudou em cada versão.">
          <a className="botao" href={`${REPO}/blob/main/CHANGELOG.md`} target="_blank" rel="noreferrer">Abrir o CHANGELOG</a>
        </Linha>
        <Linha titulo="Pasta de dados" det="Onde ficam o banco, as capas e as configurações deste PC.">
          <button className="botao" onClick={() => abrir(() => api()?.janela.abrirPastaDados())}><I.Pasta />Abrir a pasta</button>
        </Linha>
        <Linha titulo="Log do app" det="Registro de erros e eventos, útil para achar o motivo de um problema.">
          <button className="botao" onClick={() => abrir(() => api()?.janela.abrirLog())}>Abrir o log</button>
        </Linha>
        {erro && <div className="erro-form" role="alert">{erro}</div>}
      </Cartao>
      <Cartao Ic={I.Cadeado} nome="Privacidade">
        <p className="cfg-texto">
          Chaves e logins ficam criptografados no seu usuário do Windows. O Zenith só conversa com as APIs das próprias lojas; o nome dos
          jogos sem capa vai para a busca pública da Steam, só para achar a arte.
        </p>
      </Cartao>
    </>
  )
}

export function Configuracoes({ secao }: { secao?: string }) {
  const atual = SECOES.find((s) => s.id === secao) ?? SECOES[0]
  useEffect(() => {
    document.querySelector('.conteudo')?.scrollTo({ top: 0 })
  }, [atual.id])
  return (
    <div className="pagina cfg">
      <div className="cabecalho"><div><h1>Configurações</h1><p>Lojas, atalhos, gravação e o jeito que o Zenith se comporta.</p></div></div>
      <div className="cfg-grade">
        <nav className="cfg-nav" aria-label="Seções das configurações">
          {SECOES.map(({ id, nome, Ic }) => (
            <button key={id} className={`item-lateral ${atual.id === id ? 'ativo' : ''}`} aria-current={atual.id === id ? 'page' : undefined} onClick={() => (location.hash = `configuracoes/${id}`)}>
              <Ic />
              {nome}
            </button>
          ))}
        </nav>
        <div className={`cfg-secao ${['overlay', 'fps'].includes(atual.id) ? 'unico' : ''}`} key={atual.id}>
          <div className="cfg-titulo"><h2>{atual.titulo}</h2><p>{atual.desc}</p></div>
          {atual.id === 'lojas' && <SecaoLojas />}
          {atual.id === 'overlay' && <AjustesOverlay />}
          {atual.id === 'gravacao' && <CartaoObs />}
          {atual.id === 'fps' && <AjustesFps />}
          {atual.id === 'aparencia' && <SecaoAparencia />}
          {atual.id === 'sobre' && <SecaoSobre />}
        </div>
      </div>
    </div>
  )
}

