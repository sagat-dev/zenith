import { useEffect, useState } from 'react'
import { api } from '../estado'
import { SEM_DADOS, corFps, linhasHud, textoFps } from '../../../compartilhado/fps'
import type { DadosFps } from '../../../compartilhado/tipos'
import '../fps.css'

const DEMO: DadosFps = { fps: 144, gpuUso: 87, gpuTemp: 64, gpuHotspot: 78, vram: 6348, cpuUso: 23, ram: 9318 }

/** Contador de FPS por cima do jogo (`overlay.html#fps`). Janela sem cliques; recebe `fps:dados` do processo principal. */
export function HudFps({ demo = false }: { demo?: boolean }) {
  const [d, setD] = useState<DadosFps>(demo ? DEMO : SEM_DADOS)
  useEffect(() => {
    if (demo) return
    return api()?.fps.aoDados(setD)
  }, [demo])
  const linhas = linhasHud(d)
  return (
    <div className="hud-fps">
      <div className="hud-fps-numero" style={{ color: corFps(d.fps) }}>
        {textoFps(d.fps)}<small>FPS</small>
      </div>
      {linhas.map((l) => <div className="hud-fps-linha" key={l.slice(0, 3)}>{l}</div>)}
    </div>
  )
}
