import { useEffect, useState } from 'react'
import * as I from './Icones'
import { api } from '../estado'
import type { EstadoObs } from '../../../compartilhado/tipos'
import '../obs.css'

const DURACOES = [15, 30, 60, 120]
const mmss = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function Chave({ ligada, rotulo, onClick, desligada }: { ligada: boolean; rotulo: string; onClick: () => void; desligada?: boolean }) {
  return (
    <button role="switch" aria-checked={ligada} aria-label={rotulo} className={`chave-liga ${ligada ? 'ligada' : ''}`} disabled={desligada} onClick={onClick}><i /></button>
  )
}

export function CartaoObs() {
  const [e, setE] = useState<EstadoObs | null>(null)
  const [ocupado, setOcupado] = useState(false)
  const [msg, setMsg] = useState<{ erro: boolean; txt: string } | null>(null)
  const [agora, setAgora] = useState(Date.now())

  const usandoObs = e?.motor === 'obs'
  const gravando = !!e?.gravando

  useEffect(() => {
    api()?.obs.estado().then(setE).catch(() => undefined)
    return api()?.obs.aoMudar(setE)
  }, [])
  // O gravador do Zenith avisa toda mudança (aoMudar). Só o OBS pode abrir/fechar por fora, então só ele precisa de sondagem.
  useEffect(() => {
    if (!usandoObs) return
    const t = setInterval(() => api()?.obs.estado().then(setE).catch(() => undefined), 5000)
    return () => clearInterval(t)
  }, [usandoObs])
  // O relógio de 1 s só roda durante a gravação.
  useEffect(() => {
    if (!gravando) return
    setAgora(Date.now())
    const r = setInterval(() => setAgora(Date.now()), 1000)
    return () => clearInterval(r)
  }, [gravando])

  const ajustar = async (chave: string, valor: string) => {
    try {
      await api()?.obs.definirAjuste(chave, valor)
    } catch (x) {
      setMsg({ erro: true, txt: erroTexto(x) })
    }
    api()?.obs.estado().then(setE).catch(() => undefined)
  }

  const erroTexto = (x: unknown): string => (x instanceof Error ? x.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, '') : 'Não deu certo.')

  async function baixar() {
    setMsg(null)
    setOcupado(true)
    try {
      const r = await api()?.obs.baixarGravador()
      if (r && !r.ok) setMsg({ erro: true, txt: r.erro ?? 'Não deu certo.' })
    } catch (x) {
      setMsg({ erro: true, txt: erroTexto(x) })
    } finally {
      setOcupado(false)
      api()?.obs.estado().then(setE).catch(() => undefined)
    }
  }

  async function preparar() {
    setOcupado(true)
    setMsg(null)
    try {
      const r = await api()?.obs.preparar()
      if (r && !r.ok) setMsg({ erro: true, txt: r.erro ?? 'Não deu certo.' })
      else setMsg({ erro: false, txt: 'Pronto. Na primeira gravação o Zenith abre o OBS sozinho.' })
    } catch (x) {
      setMsg({ erro: true, txt: erroTexto(x) })
    } finally {
      setOcupado(false)
      api()?.obs.estado().then(setE).catch(() => undefined)
    }
  }

  let estado: { cls: string; txt: string; det: string }
  if (!e) estado = { cls: 'pendente', txt: 'Lendo…', det: 'Procurando o gravador.' }
  else if (usandoObs) {
    if (!e.instalado) estado = { cls: 'aviso', txt: 'OBS não encontrado', det: 'Instale o OBS Studio para gravar por ele.' }
    else if (!e.websocketLigado) estado = { cls: 'aviso', txt: 'Falta preparar', det: 'Liga a conexão do OBS com o Zenith. Feito uma vez, com o OBS fechado.' }
    else if (e.gravando) estado = { cls: 'ok', txt: 'Gravando', det: 'Gravação em andamento.' }
    else if (e.conectado) estado = { cls: 'ok', txt: 'Conectado', det: e.replayAtivo ? 'OBS aberto, replay ligado.' : 'OBS aberto e pronto.' }
    else estado = { cls: 'ok', txt: 'Pronto', det: 'O Zenith abre o OBS quando você gravar.' }
  } else if (e.baixando !== undefined) estado = { cls: 'pendente', txt: 'Baixando…', det: `Baixando o gravador, ${Math.round(e.baixando * 100)}%.` }
  else if (!e.ffmpeg) estado = { cls: 'aviso', txt: 'Falta o gravador', det: 'O Zenith grava sozinho, sem o OBS. Falta baixar uma vez.' }
  else if (e.gravando) estado = { cls: 'ok', txt: 'Gravando', det: `Gravando há ${mmss(agora - (e.gravandoDesde ?? agora))}.` }
  else if (e.replayLigado) estado = { cls: 'ok', txt: 'Replay ligado', det: `Guardando os últimos ${e.replaySegundos} s.` }
  else estado = { cls: 'ok', txt: 'Pronto', det: 'Grava quando você usar o atalho.' }

  return (
    <div className="bloco cartao-obs">
      <h3><I.Gravar width={16} height={16} />Gravação<span className="extra"><span className={`estado ${estado.cls}`}>{estado.txt}</span></span></h3>

      {!usandoObs && e && (
        <>
          <div className="conta">
            <div className="txt"><b>Gravador do Zenith</b><small>{estado.det}</small></div>
            {!e.ffmpeg && (
              <button className="botao primario" onClick={baixar} disabled={ocupado || e.baixando !== undefined}>
                {e.baixando !== undefined ? `Baixando ${Math.round(e.baixando * 100)}%` : 'Baixar o gravador (~100 MB)'}
              </button>
            )}
          </div>
          {e.baixando !== undefined && <div className="barra-baixando" role="progressbar" aria-valuenow={Math.round(e.baixando * 100)}><i style={{ width: `${e.baixando * 100}%` }} /></div>}
          <div className="conta">
            <div className="txt"><b>Guardar os últimos segundos enquanto joga</b><small>Liga sozinho quando um jogo abre.</small></div>
            <Chave ligada={e.replayAuto !== false} rotulo="Guardar os últimos segundos enquanto joga" onClick={() => ajustar('gravacao:replay_auto', e.replayAuto !== false ? '0' : '1')} />
          </div>
          <div className="conta">
            <div className="txt"><b>Duração do replay</b></div>
            <div className="seletor-replay" role="radiogroup" aria-label="Duração do replay">
              {DURACOES.map((d) => (
                <button key={d} role="radio" aria-checked={e.replaySegundos === d} className={e.replaySegundos === d ? 'sel' : ''} onClick={() => ajustar('gravacao:replay_s', String(d))}>{d} s</button>
              ))}
            </div>
          </div>
          {e.aviso && <p className="nota-obs">{e.aviso}</p>}
          {e.erro && <div className="erro-form" role="alert">{e.erro}</div>}
        </>
      )}

      {usandoObs && e && (
        <>
          <div className="conta">
            <div className="txt"><b>OBS Studio</b><small>{estado.det}</small></div>
            {e.instalado && !e.websocketLigado && (
              <button className="botao primario" onClick={preparar} disabled={ocupado || e.aberto}>{ocupado ? 'Preparando…' : 'Preparar o OBS'}</button>
            )}
          </div>
          {e.instalado && !e.websocketLigado && e.aberto && <p className="nota-obs">O OBS está aberto. Feche ele para preparar.</p>}
          <p className="nota-obs">Grava pelo OBS com um perfil próprio, o "Zenith", sem mexer nas suas cenas.</p>
        </>
      )}

      {msg && <div className={msg.erro ? 'erro-form' : 'nota-obs ok'} role={msg.erro ? 'alert' : 'status'}>{msg.txt}</div>}
      <p className="nota-obs">Os arquivos ficam em Vídeos\Zenith\jogo.</p>
      <button className="botao" onClick={() => api()?.obs.abrirPasta()}><I.Pasta />Abrir pasta das gravações</button>

      {e && (
        <div className="conta motor-obs">
          <div className="txt"><small>Usar o OBS instalado em vez disso</small></div>
          <Chave ligada={usandoObs} rotulo="Usar o OBS instalado em vez do gravador do Zenith" onClick={() => ajustar('gravacao:motor', usandoObs ? 'zenith' : 'obs')} />
        </div>
      )}
    </div>
  )
}
