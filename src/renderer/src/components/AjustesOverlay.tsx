import { useEffect, useState } from 'react'
import * as I from './Icones'
import { api } from '../estado'
import type { AtalhosOverlay } from '../../../compartilhado/tipos'
import { ATALHOS_PADRAO, NOMES_ATALHOS, aceleradorDeTecla } from '../../../compartilhado/atalhos'
import '../overlay.css'

const ORDEM: (keyof AtalhosOverlay)[] = ['overlay', 'gravar', 'replay', 'print', 'fps']

/** Bloco "Overlay e atalhos" de Contas e ajustes. */
export function AjustesOverlay() {
  const [atalhos, setAtalhos] = useState<AtalhosOverlay>(ATALHOS_PADRAO)
  const [capturando, setCapturando] = useState<keyof AtalhosOverlay | null>(null)
  const [capturar, setCapturar] = useState(true)
  const [erro, setErro] = useState<{ qual: keyof AtalhosOverlay; texto: string } | null>(null)

  useEffect(() => {
    api()?.overlay.atalhos().then(setAtalhos)
    api()?.overlay.capturarEntrada().then(setCapturar).catch(() => undefined)
  }, [])

  useEffect(() => {
    if (!capturando) return
    const qual = capturando
    const tecla = async (e: KeyboardEvent) => {
      e.preventDefault()
      e.stopPropagation()
      if (e.key === 'Escape') { setCapturando(null); return }
      const acel = aceleradorDeTecla(e)
      if (!acel) return // só modificador, ou tecla sem modificador: continua esperando
      setCapturando(null)
      const r = await api()?.overlay.definirAtalho(qual, acel)
      if (!r) return
      setAtalhos(r.atalhos)
      setErro(r.ok ? null : { qual, texto: r.erro ?? 'Não deu para usar esse atalho' })
    }
    window.addEventListener('keydown', tecla, true)
    return () => window.removeEventListener('keydown', tecla, true)
  }, [capturando])

  return (
    <div className="bloco bloco-atalhos">
      <h3><I.Overlay width={16} height={16} />Overlay e atalhos</h3>
      <div className="lista-atalhos">
        {ORDEM.map((qual) => (
          <div className="linha-atalho" key={qual}>
            <div className="linha-atalho-topo">
              <span className="nome">{NOMES_ATALHOS[qual]}</span>
              <button
                className={`campo-atalho ${capturando === qual ? 'capturando' : ''}`}
                aria-label={`Atalho: ${NOMES_ATALHOS[qual]}`}
                onClick={() => { setErro(null); setCapturando(capturando === qual ? null : qual) }}
                onBlur={() => capturando === qual && setCapturando(null)}
              >
                {capturando === qual
                  ? <span className="aguardando">Aperte as teclas…</span>
                  : atalhos[qual].split('+').map((t, i) => <kbd key={i}>{t}</kbd>)}
              </button>
            </div>
            {erro?.qual === qual && <div className="atalho-erro" role="alert">{erro.texto}</div>}
          </div>
        ))}
      </div>
      <div className="conta" style={{ marginTop: 12 }}>
        <div className="txt">
          <b>Usar mouse e teclado no overlay</b>
          <small>Enquanto o overlay está aberto o jogo não recebe mouse nem teclado. Nada é injetado no jogo.</small>
        </div>
        <button
          role="switch" aria-checked={capturar} aria-label="Usar mouse e teclado no overlay"
          className={`chave-liga ${capturar ? 'ligada' : ''}`}
          onClick={() => api()?.overlay.definirCapturarEntrada(!capturar).then(setCapturar).catch(() => undefined)}
        ><i /></button>
      </div>
      <p className="nota-atalhos">
        Sem injetar nada no jogo, seguro com anticheat. Em tela cheia exclusiva o overlay não aparece: use janela sem bordas.
      </p>
    </div>
  )
}
