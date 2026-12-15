import type { ComponentType, SVGProps } from 'react'
import * as I from './Icones'
import { Capa } from './Base'
import { AvatarPerfil, usePerfilMini } from './PerfilMini'
import { AvisoAtualizacao } from './Atualizacao'
import { ICONE_LOJA } from './IconesLojas'
import { LOJAS, type Loja } from '../dados'
import { formatarDuracao, useAgora, useProgressoSinc } from '../estado'
import type { JogoUI, SessaoAtiva } from '../../../compartilhado/tipos'

const NOME_SINC = { steam: 'Steam', epic: 'Epic', gog: 'GOG', xbox: 'Xbox' } as const

export type Tela = 'biblioteca' | 'jogo' | 'conquistas' | 'estatisticas' | 'configuracoes' | 'contas' | 'sincronizar' | 'perfil'

const PRINCIPAIS: { id: Tela; nome: string; Ic: ComponentType<SVGProps<SVGSVGElement>> }[] = [
  { id: 'biblioteca', nome: 'Biblioteca', Ic: I.Biblioteca },
  { id: 'conquistas', nome: 'Conquistas', Ic: I.Trofeu },
  { id: 'estatisticas', nome: 'Estatísticas', Ic: I.Grafico },
  { id: 'configuracoes', nome: 'Configurações', Ic: I.Engrenagem }
]

interface Props {
  tela: Tela
  ir: (t: Tela | `${Tela}/${string}`) => void
  jogos: JogoUI[]
  ativas: SessaoAtiva[]
  loja: Loja | null
  setLoja: (l: Loja | null) => void
  limparBusca: () => void
  abrir: (id: string) => void
}

export function Lateral({ tela, ir, jogos, ativas, loja, setLoja, limparBusca, abrir }: Props) {
  const visiveis = jogos.filter((j) => !j.oculto)
  const porLoja = visiveis.reduce<Partial<Record<Loja, number>>>((acc, j) => ((acc[j.loja] = (acc[j.loja] ?? 0) + 1), acc), {})
  const lojas = (Object.keys(LOJAS) as Loja[]).filter((l) => porLoja[l])
  const sinc = useProgressoSinc()
  const perfil = usePerfilMini()
  const ativo = (t: Tela) => tela === t || (t === 'configuracoes' && tela === 'contas') || (t === 'biblioteca' && (tela === 'jogo' || tela === 'sincronizar'))
  return (
    <nav className="lateral" aria-label="Principal">
      {PRINCIPAIS.map(({ id, nome, Ic }) => (
        <button
          key={id}
          className={`item-lateral ${ativo(id) && !(id === 'biblioteca' && loja) ? 'ativo' : ''}`}
          aria-current={ativo(id) && !(id === 'biblioteca' && loja) ? 'page' : undefined}
          onClick={() => {
            if (id === 'biblioteca') {
              setLoja(null)
              limparBusca()
            }
            ir(id)
          }}
        >
          <Ic />
          {nome}
          {id === 'biblioteca' && <span className="contagem">{visiveis.length}</span>}
        </button>
      ))}
      {lojas.length > 0 && <h6>Lojas</h6>}
      {lojas.map((l) => {
        const Ic = ICONE_LOJA[l]
        return (
          <button
            key={l}
            className={`item-lateral ${loja === l && ativo('biblioteca') ? 'ativo' : ''}`}
            aria-current={loja === l && ativo('biblioteca') ? 'page' : undefined}
            onClick={() => {
              // Clicar de novo na loja aberta não sai dela: volta ao início da lista, como um recarregar.
              const topo = () => document.querySelector('.conteudo')?.scrollTo({ top: 0, behavior: loja === l ? 'smooth' : 'auto' })
              if (loja === l && tela === 'biblioteca') return topo()
              setLoja(l)
              if (tela === 'biblioteca') requestAnimationFrame(topo)
              else ir('biblioteca')
            }}
          >
            <Ic className="ic-loja" />
            {LOJAS[l].nome}
            <span className="contagem">{porLoja[l]}</span>
          </button>
        )
      })}
      <div className="rodape">
        {sinc && (
          <div className="sinc-lateral" role="button" tabIndex={0} aria-label="Sincronização em andamento, abrir Configurações" onClick={() => ir('configuracoes/lojas')} onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && (e.preventDefault(), ir('configuracoes/lojas'))}>
            <I.Sincronizar className="girando" />
            <span>{sinc.etapa === 'biblioteca' ? `Lendo sua conta ${NOME_SINC[sinc.loja ?? 'steam']}…` : `Conquistas ${NOME_SINC[sinc.loja ?? 'steam']}: ${sinc.feitos} de ${sinc.total}`}</span>
            <div className="prog"><i style={{ width: `${sinc.total ? (sinc.feitos / sinc.total) * 100 : 4}%` }} /></div>
          </div>
        )}
        <AvisoAtualizacao />
        {ativas[0] && <JogandoAgora sessao={ativas[0]} jogo={jogos.find((j) => j.id === ativas[0].jogoId)} abrir={abrir} />}
        <button className={`perfil-lateral ${tela === 'perfil' ? 'ativo' : ''}`} aria-current={tela === 'perfil' ? 'page' : undefined} aria-label="Meu perfil" onClick={() => ir('perfil')}>
          <span className="avatar-pequeno"><AvatarPerfil src={perfil?.avatar} nome={perfil?.nome ?? '?'} /></span>
          <span style={{ minWidth: 0 }}>
            <span className="nome">{perfil?.nome ?? 'Meu perfil'}</span>
            <small>Meu perfil</small>
          </span>
        </button>
      </div>
    </nav>
  )
}

function JogandoAgora({ sessao, jogo, abrir }: { sessao: SessaoAtiva; jogo?: JogoUI; abrir: (id: string) => void }) {
  const agora = useAgora()
  return (
    <button className="jogando-agora" style={{ width: '100%', textAlign: 'left' }} onClick={() => abrir(sessao.jogoId)}>
      <div className="mini-capa" style={{ overflow: 'hidden', flex: 'none' }}>
        {jogo && <Capa jogo={jogo} />}
      </div>
      <div style={{ minWidth: 0 }}>
        <small><span className="ponto-vivo" />Jogando agora</small>
        <b style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{sessao.nome}</b>
        <small>{formatarDuracao(agora - sessao.inicio)} nesta sessão</small>
      </div>
    </button>
  )
}
