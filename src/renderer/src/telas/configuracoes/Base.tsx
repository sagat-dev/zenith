import { useEffect, useState, type ComponentType, type ReactNode, type SVGProps } from 'react'
import { nomeLoja } from '../../dados'
import { msgErro } from '../../estado'
import type { ProgressoSinc } from '../../../../compartilhado/tipos'

export type Icone = ComponentType<SVGProps<SVGSVGElement>>

/** Avatar da conta; sem imagem (ou com erro) cai no ícone da loja. */
export function Avatar({ src, Ic }: { src?: string | null; Ic: Icone }) {
  const [quebrou, setQuebrou] = useState(false)
  useEffect(() => setQuebrou(false), [src])
  if (src && !quebrou) return <img className="avatar" src={src} alt="" onError={() => setQuebrou(true)} onLoad={(e) => e.currentTarget.naturalWidth === 0 && setQuebrou(true)} referrerPolicy="no-referrer" />
  return <div className="logo"><Ic width={20} height={20} /></div>
}

/** Barra de progresso da sincronização, só para a loja em curso. */
export function ProgressoLoja({ prog, loja }: { prog: ProgressoSinc | null; loja: string }) {
  if (!prog || (prog.loja ?? 'steam') !== loja) return null
  const nome = nomeLoja(loja)
  return (
    <div className="progresso-sinc" role="status" aria-live="polite">
      <span>{prog.etapa === 'biblioteca' ? `Lendo a biblioteca da ${nome}…` : `Conquistas da ${nome}: ${prog.feitos} de ${prog.total} jogos`}</span>
      <div className="prog"><i style={{ width: `${prog.total ? (prog.feitos / prog.total) * 100 : 5}%` }} /></div>
    </div>
  )
}

/** Roda uma ação do IPC e devolve o texto do erro (vazio se deu certo). */
export async function tentar(fn: () => Promise<unknown> | undefined): Promise<string> {
  try {
    await fn()
    return ''
  } catch (e) {
    return msgErro(e)
  }
}

/** Cartão de configuração: cabeçalho (ícone, nome, estado, ações) e corpo. */
export function Cartao({ Ic, nome, estado, acoes, children }: { Ic: Icone; nome: string; estado?: { ligado: boolean; texto: string }; acoes?: ReactNode; children?: ReactNode }) {
  return (
    <section className="cfg-cartao" aria-label={nome}>
      <header className="cfg-cab">
        <span className="cfg-ic"><Ic width={18} height={18} /></span>
        <h3>{nome}</h3>
        {estado && <span className={`cfg-estado ${estado.ligado ? 'on' : ''}`}><i />{estado.texto}</span>}
        {acoes && <div className="cfg-acoes">{acoes}</div>}
      </header>
      {children && <div className="cfg-corpo">{children}</div>}
    </section>
  )
}

/** Linha de opção: título e descrição à esquerda, controle à direita. */
export function Linha({ titulo, det, esquerda, children }: { titulo: string; det?: ReactNode; esquerda?: ReactNode; children?: ReactNode }) {
  return (
    <div className="cfg-linha">
      {esquerda}
      <div className="txt"><b>{titulo}</b>{det && <small>{det}</small>}</div>
      {children}
    </div>
  )
}

export function Interruptor({ ligado, rotulo, onClick, desligado }: { ligado: boolean; rotulo: string; onClick: () => void; desligado?: boolean }) {
  return (
    <button role="switch" aria-checked={ligado} aria-label={rotulo} className={`chave-liga ${ligado ? 'ligada' : ''}`} disabled={desligado} onClick={onClick}><i /></button>
  )
}
