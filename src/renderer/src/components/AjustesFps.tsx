import { useEffect, useState } from 'react'
import * as I from './Icones'
import { api } from '../estado'
import { CANTOS } from '../../../compartilhado/fps'
import { ATALHOS_PADRAO } from '../../../compartilhado/atalhos'
import type { CantoFps, EstadoFps } from '../../../compartilhado/tipos'
import '../overlay.css'
import '../fps.css'

/** Bloco "Contador de FPS" de Contas (o interruptor liga/desliga e o canto da tela). */
export function AjustesFps() {
  const [e, setE] = useState<EstadoFps | null>(null)
  const [atalho, setAtalho] = useState<string>(ATALHOS_PADRAO.fps)

  useEffect(() => {
    const z = api()
    if (!z) return
    z.fps.estado().then(setE).catch(() => undefined)
    z.overlay.atalhos().then((a) => setAtalho(a.fps)).catch(() => undefined)
    return z.fps.aoMudar(setE)
  }, [])

  const definir = (chave: 'ligado' | 'canto', valor: string): void => {
    api()?.fps.definir(chave, valor).then(setE).catch(() => undefined)
  }
  const ligado = !!e?.ligado
  return (
    <div className="bloco">
      <h3><I.Overlay width={16} height={16} />Contador de FPS</h3>
      {e && (
        <p className={`fps-estado ${e.disponivel ? '' : 'indisponivel'}`} role="status">
          <i className="ponto-fps" />
          {e.disponivel
            ? (e.rodando ? 'Contando agora' : 'Pronto: placa AMD encontrada')
            : (e.motivo ?? 'Indisponível neste PC')}
        </p>
      )}
      <div className="conta">
        <div className="txt"><b>Mostrar durante os jogos</b><small>Fica escondido; aperte {atalho} durante o jogo para mostrar ou esconder. Só aparece por cima do jogo.</small></div>
        <button
          role="switch" aria-checked={ligado} aria-label="Mostrar o contador de FPS durante os jogos"
          className={`chave-liga ${ligado ? 'ligada' : ''}`} disabled={!e || !e.disponivel} onClick={() => definir('ligado', ligado ? '0' : '1')}
        ><i /></button>
      </div>
      <div className="linha-atalho-topo" style={{ marginTop: 8 }}><span className="nome">Canto da tela</span></div>
      <div className="fps-cantos" role="radiogroup" aria-label="Canto da tela">
        {CANTOS.map((c) => (
          <button
            key={c.id} role="radio" aria-checked={e?.canto === c.id}
            className={`chip ${e?.canto === (c.id as CantoFps) ? 'ativo' : ''}`} onClick={() => definir('canto', c.id)}
          >{c.nome}</button>
        ))}
      </div>
      <p className="nota-atalhos">
        Lê os dados pelo driver da AMD, sem mexer no jogo. Em tela cheia exclusiva o contador não aparece: use janela sem bordas.
      </p>
    </div>
  )
}
