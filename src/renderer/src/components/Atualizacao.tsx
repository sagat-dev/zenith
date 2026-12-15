import { useEffect, useState } from 'react'
import * as I from './Icones'
import { api, msgErro, quandoFoi } from '../estado'
import type { EstadoAtualizacao } from '../../../compartilhado/tipos'

export function useAtualizacao(): EstadoAtualizacao | null {
  const [e, setE] = useState<EstadoAtualizacao | null>(null)
  useEffect(() => {
    const z = api()
    if (!z?.atualizacao) return
    let vivo = true
    z.atualizacao.estado().then((r) => vivo && setE(r)).catch(() => undefined)
    const parar = z.atualizacao.aoMudar(setE)
    return () => {
      vivo = false
      parar()
    }
  }, [])
  return e
}

const instalar = () => void api()?.atualizacao.instalar()

/** Rodapé da lateral: só aparece quando há versão nova baixada. */
export function AvisoAtualizacao() {
  const e = useAtualizacao()
  if (e?.fase !== 'pronta') return null
  return (
    <button className="aviso-atualizacao" onClick={instalar} title="Fecha o Zenith, instala e abre de novo (leva alguns segundos)">
      <I.Sincronizar />
      <span>
        <b>Zenith {e.nova} pronto</b>
        <small>Reiniciar e atualizar</small>
      </span>
    </button>
  )
}

/** Cartão em Contas e ajustes > Aparência e sistema. */
export function CartaoAtualizacao() {
  const e = useAtualizacao()
  const [erro, setErro] = useState('')
  const verificar = async () => {
    setErro('')
    try {
      await api()?.atualizacao.verificar()
    } catch (x) {
      setErro(msgErro(x))
    }
  }
  if (!e) return null
  const texto =
    e.fase === 'desligado' ? e.motivo ?? 'Atualização automática desligada.'
    : e.fase === 'verificando' ? 'Procurando versão nova…'
    : e.fase === 'baixando' ? `Baixando a versão ${e.nova}… ${e.progresso ?? 0}%`
    : e.fase === 'pronta' ? `A versão ${e.nova} já foi baixada. Reinicie para usar (ou ela entra sozinha quando você sair do Zenith).`
    : e.fase === 'erro' ? e.erro ?? 'Não deu para atualizar.'
    : `Você está na versão mais nova${e.verificadoEm ? ` (conferido ${quandoFoi(e.verificadoEm)})` : ''}. O Zenith confere sozinho pelo GitHub a cada 6 horas.`
  return (
    <div className="conta">
      <div className="txt">
        <b>Versão {e.atual}</b>
        <small>{texto}</small>
        {e.fase === 'baixando' && <div className="barra-atualizacao"><i style={{ width: `${e.progresso ?? 0}%` }} /></div>}
        {(e.fase === 'baixando' || e.fase === 'pronta') && !!e.notas?.length && (
          <div className="notas-atualizacao">
            <span>O que muda na {e.nova}</span>
            <ul>{e.notas.map((n, i) => <li key={i}>{n}</li>)}</ul>
          </div>
        )}
        {erro && <small className="erro-form" role="alert">{erro}</small>}
      </div>
      {e.fase === 'pronta' ? (
        <button className="botao primario" onClick={instalar}><I.Sincronizar />Reiniciar e atualizar</button>
      ) : (
        <button className="botao" disabled={e.fase === 'desligado' || e.fase === 'verificando' || e.fase === 'baixando'} onClick={() => void verificar()}>
          <I.Sincronizar className={e.fase === 'verificando' ? 'girando' : undefined} />Procurar atualização
        </button>
      )}
    </div>
  )
}
