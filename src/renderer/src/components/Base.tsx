import { useEffect, useState } from 'react'
import logo from '../../../../assets/logo/simbolo_64.png'
import * as I from './Icones'
import { ICONE_LOJA } from './IconesLojas'
import { arteSteam, LOJAS, type Loja } from '../dados'
import type { JogoUI } from '../../../compartilhado/tipos'
import { api } from '../estado'

export const LOGO = logo

export function BarraTitulo() {
  const [max, setMax] = useState(false)
  useEffect(() => {
    api()?.janela.maximizada().then(setMax)
    return api()?.janela.aoMudar((e) => setMax(e.maximizada))
  }, [])
  return (
    <header className="titulo" onDoubleClick={() => api()?.janela.maximizar()}>
      <div className="marca">
        <img src={logo} alt="" />
        <span>ZENITH</span>
      </div>
      <div className="espaco" />
      {/* controles da janela: traço fino; cada um tem sua cor (ouro, azul, rubi), discreta parada e acesa no hover */}
      <div className="controles" onDoubleClick={(e) => e.stopPropagation()}>
        <button className="controle ouro" aria-label="Minimizar" title="Minimizar" onClick={() => api()?.janela.minimizar()}>
          <I.Minimizar />
        </button>
        <button className="controle azul" aria-label={max ? 'Restaurar' : 'Maximizar'} title={max ? 'Restaurar' : 'Maximizar'} onClick={() => api()?.janela.maximizar()}>
          {max ? <I.Restaurar /> : <I.Maximizar />}
        </button>
        <button className="controle rubi" aria-label="Fechar" title="Fechar" onClick={() => api()?.janela.fechar()}>
          <I.Fechar />
        </button>
      </div>
    </header>
  )
}

export function CampoBusca({ busca, setBusca }: { busca: string; setBusca: (t: string) => void }) {
  return (
    <label className="busca">
      <I.Lupa width={14} height={14} />
      <input id="busca-global" name="busca" aria-label="Buscar jogos" autoComplete="off" spellCheck={false} placeholder="Buscar na biblioteca" value={busca} onChange={(e) => setBusca(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setBusca('')} />
      {busca ? (
        <button className="limpar" aria-label="Limpar busca" onClick={() => setBusca('')}><I.Fechar width={10} height={10} /></button>
      ) : (
        <kbd>Ctrl K</kbd>
      )}
    </label>
  )
}

export function Selo({ loja, comNome = false }: { loja: Loja; comNome?: boolean }) {
  const l = LOJAS[loja]
  const Ic = ICONE_LOJA[loja]
  return (
    <span className={`selo ${comNome ? 'com-nome' : ''}`} title={l.nome} {...(comNome ? {} : { role: 'img', 'aria-label': l.nome })}>
      <Ic />
      {comNome && l.nome}
    </span>
  )
}

/** Cor estável a partir do nome (capa gerada quando não há arte). */
function coresDoNome(nome: string): [string, string] {
  let h = 0
  for (const c of nome) h = (h * 31 + c.charCodeAt(0)) >>> 0
  const matiz = h % 360
  return [`hsl(${matiz} 45% 32%)`, `hsl(${(matiz + 30) % 360} 50% 9%)`]
}

export function Capa({ jogo, tipo = 'capa' }: { jogo: Pick<JogoUI, 'nome' | 'arteAppId' | 'loja' | 'capaUrl' | 'heroiUrl' | 'capaPropria'>; tipo?: 'capa' | 'heroi' }) {
  // ordem: arte da Steam (cache local) → arte da própria loja → capa gerada
  const fontes = [
    tipo === 'capa' ? jogo.capaPropria : null,
    jogo.arteAppId ? arteSteam(jogo.arteAppId, tipo) : null,
    tipo === 'heroi' ? jogo.heroiUrl : null,
    jogo.capaUrl
  ].filter(Boolean) as string[]
  const [falhas, setFalhas] = useState(0)
  useEffect(() => setFalhas(0), [jogo.arteAppId, jogo.capaUrl, jogo.capaPropria])
  if (falhas < fontes.length) {
    return <img key={fontes[falhas]} className={tipo === 'heroi' ? 'arte' : 'capa'} src={fontes[falhas]} onError={() => setFalhas((n) => n + 1)} alt="" draggable={false} loading={tipo === 'heroi' ? 'eager' : 'lazy'} decoding="async" />
  }
  const [a, b] = coresDoNome(jogo.nome)
  return (
    <div className={`capa-gerada ${tipo === 'heroi' ? 'arte' : ''}`} style={{ background: `linear-gradient(155deg, ${a}, ${b})` }}>
      <b>{jogo.nome}</b>
    </div>
  )
}

export function Progresso({ pct, ouro }: { pct: number; ouro?: boolean }) {
  return (
    <div className={`prog ${ouro ? 'ouro' : ''}`}>
      <i style={{ width: `${Math.max(0, Math.min(100, pct))}%` }} />
    </div>
  )
}

/** Aviso curto no rodapé. A região role=status fica sempre montada para o leitor de tela anunciar o texto novo. */
export function Toast({ texto }: { texto: string }) {
  return (
    <div role="status" aria-live="polite">
      {texto && <div className="toast"><I.Info />{texto}</div>}
    </div>
  )
}
