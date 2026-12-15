import { useCallback, useEffect, useState } from 'react'
import { BarraTitulo } from './components/Base'
import { ErrorBoundary } from './components/ErrorBoundary'
import { Lateral, type Tela } from './components/Lateral'
import { Biblioteca } from './telas/Biblioteca'
import { PaginaJogo } from './telas/Jogo'
import { Estatisticas } from './telas/Outras'
import { Levar } from './telas/Levar'
import { Conquistas } from './telas/Conquistas'
import { Configuracoes } from './telas/Configuracoes'
import { Perfil } from './telas/Perfil'
import { useBiblioteca, useSessoesAtivas } from './estado'
import type { Loja } from './dados'
import type { JogoUI } from '../../compartilhado/tipos'

const VAZIO: JogoUI[] = []

const TELAS: Tela[] = ['biblioteca', 'jogo', 'conquistas', 'estatisticas', 'configuracoes', 'contas', 'sincronizar', 'perfil']

// A janela é destruída ao ir para a bandeja (economia de RAM): ao recriar, o main abre com #voltar
// e a tela volta para a última. Ao abrir o app do zero começa na Biblioteca.
if (location.hash === '#voltar') {
  const ultima = localStorage.getItem('zenith:ultimaRota')
  history.replaceState(null, '', ultima && ultima !== 'voltar' ? '#' + ultima : location.pathname)
}

function lerHash(): { tela: Tela; jogo?: string } {
  localStorage.setItem('zenith:ultimaRota', location.hash.replace('#', ''))
  const [t, j] = location.hash.replace('#', '').split('/')
  const tela = TELAS.includes(t as Tela) ? (t as Tela) : 'biblioteca'
  let jogo: string | undefined
  if (j) {
    try {
      jogo = decodeURIComponent(j)
    } catch {
      jogo = j // hash malformado: usa o texto cru em vez de derrubar a tela
    }
  }
  return { tela, jogo }
}

export function App() {
  const [rota, setRota] = useState(lerHash)
  const [loja, setLoja] = useState<Loja | null>(null)
  const [busca, setBusca] = useState('')
  const { jogos } = useBiblioteca()
  const ativas = useSessoesAtivas()

  useEffect(() => {
    const f = () => setRota(lerHash())
    window.addEventListener('hashchange', f)
    const atalhos = (e: KeyboardEvent) => {
      if (e.ctrlKey && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        if (!location.hash.startsWith('#biblioteca') && location.hash !== '') location.hash = 'biblioteca'
        setTimeout(() => document.getElementById('busca-global')?.focus(), 30)
      }
    }
    window.addEventListener('keydown', atalhos)
    return () => {
      window.removeEventListener('hashchange', f)
      window.removeEventListener('keydown', atalhos)
    }
  }, [])

  // O filtro de loja só vale para a Biblioteca (e o jogo aberto a partir dela). Ao passar por outra tela ele é
  // esquecido; senão, abrir um jogo pelo Perfil ou pelas Conquistas deixava a loja antiga marcada na lateral.
  useEffect(() => {
    if (rota.tela !== 'biblioteca' && rota.tela !== 'jogo' && rota.tela !== 'sincronizar') setLoja(null)
  }, [rota.tela])

  const ir = useCallback((t: Tela | `${Tela}/${string}`) => {
    location.hash = t
  }, [])
  const abrir = useCallback((id: string) => {
    location.hash = `jogo/${encodeURIComponent(id)}`
  }, [])
  // Buscar leva para a biblioteca.
  const buscar = (t: string) => {
    setBusca(t)
    if (t && rota.tela !== 'biblioteca') ir('biblioteca')
  }
  // Só no autoteste (o main marca a janela) a tela "jogo" vem sem id e mostra o jogo mais recente; fora dele, sem id = não encontrado.
  const emAutoteste = !!(window as { __zenithAutoteste?: boolean }).__zenithAutoteste
  const idJogo = rota.jogo ?? (emAutoteste ? jogos?.find((j) => !j.oculto && (rota.tela !== 'sincronizar' || j.loja !== 'steam'))?.id : undefined)
  const semJogo = (rota.tela === 'jogo' || rota.tela === 'sincronizar') && !idJogo && jogos !== null
  const lista = jogos ?? VAZIO

  return (
    <div className="app">
      <BarraTitulo />
      <div className="corpo">
        <Lateral tela={rota.tela} ir={ir} jogos={lista} ativas={ativas} loja={loja} setLoja={setLoja} limparBusca={() => setBusca('')} abrir={abrir} />
        <ErrorBoundary key={rota.tela === 'configuracoes' || rota.tela === 'contas' ? 'cfg' : rota.tela + (rota.jogo ?? '')}>
        <main className="conteudo" key={rota.tela === 'configuracoes' || rota.tela === 'contas' ? 'cfg' : rota.tela + (rota.jogo ?? '')}>
          {semJogo && (
            <div className="pagina">
              <div className="vazio">
                <b>Jogo não encontrado</b>
                <span>O link não aponta para nenhum jogo da biblioteca.</span>
                <button className="botao primario" style={{ marginTop: 6 }} onClick={() => ir('biblioteca')}>Ir para a Biblioteca</button>
              </div>
            </div>
          )}
          {rota.tela === 'biblioteca' && <Biblioteca jogos={jogos} ativas={ativas} loja={loja} busca={busca} setBusca={buscar} abrir={abrir} />}
          {rota.tela === 'jogo' && jogos !== null && !semJogo && (
            <PaginaJogo jogo={lista.find((j) => j.id === idJogo)} ativas={ativas} voltar={() => ir('biblioteca')} sincronizar={() => (location.hash = `sincronizar/${encodeURIComponent(idJogo ?? '')}`)} />
          )}
          {rota.tela === 'conquistas' && <Conquistas jogos={lista} abrir={abrir} irContas={() => ir('configuracoes/lojas')} />}
          {rota.tela === 'estatisticas' && <Estatisticas jogos={lista} />}
          {(rota.tela === 'configuracoes' || rota.tela === 'contas') && <Configuracoes secao={rota.jogo} />}
          {rota.tela === 'perfil' && <Perfil jogos={lista} />}
          {rota.tela === 'sincronizar' && jogos !== null && !semJogo && <Levar jogo={lista.find((j) => j.id === idJogo)} voltar={() => abrir(idJogo ?? '')} />}
        </main>
        </ErrorBoundary>
      </div>
    </div>
  )
}
