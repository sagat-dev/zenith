import { useEffect, useState } from 'react'
import * as I from './Icones'
import { api, dataCurta, plural } from '../estado'
import type { Gravacao } from '../../../compartilhado/tipos'
import '../obs.css'

const mb = (b: number) => (b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1048576))} MB`)

function urlImagem(g: Gravacao): string {
  // caminho relativo a Vídeos\Zenith: tudo depois de "\Zenith\"
  const i = g.arquivo.toLowerCase().lastIndexOf('\\zenith\\')
  const rel = i >= 0 ? g.arquivo.slice(i + 8) : g.nome
  return `zarte://gravacao/${encodeURIComponent(rel)}`
}

export function GaleriaGravacoes({ jogoId, nomeJogo }: { jogoId: string; nomeJogo: string }) {
  const [lista, setLista] = useState<Gravacao[] | null>(null)

  useEffect(() => {
    const carregar = () => api()?.obs.gravacoes(jogoId).then(setLista)
    carregar()
    return api()?.obs.aoSalvar(carregar)
  }, [jogoId])

  return (
    <div className="bloco">
      <h3>
        <I.Camera width={16} height={16} />Gravações
        <span className="extra">
          {lista && lista.length > 0 && `${plural(lista.length, 'arquivo', 'arquivos')} · `}
          <button className="mini-botao" aria-label={`Abrir a pasta de ${nomeJogo}`} title="Abrir a pasta" onClick={() => api()?.obs.abrirPasta(jogoId)}>
            <I.Pasta width={13} height={13} />
          </button>
        </span>
      </h3>
      {!lista || lista.length === 0 ? (
        <div className="vazio pequeno">
          <span>Nada gravado ainda. No jogo, Shift+F1 abre o overlay com Gravar, Replay e Print. A pasta dos arquivos abre no ícone de pasta acima.</span>
        </div>
      ) : (
        <div className="grade-gravacoes">
          {lista.map((g) => (
            <button key={g.arquivo} className="gravacao" onClick={() => api()?.obs.abrir(g.arquivo)} title={g.nome}>
              <span className="miniatura">
                {g.tipo === 'print' ? <img src={urlImagem(g)} alt="" loading="lazy" decoding="async" /> : <span className="play"><I.Play width={22} height={22} /></span>}
                <em>{g.tipo === 'print' ? 'Print' : g.tipo === 'replay' ? 'Replay' : 'Vídeo'}</em>
              </span>
              <b>{dataCurta(g.criadaEm)} {new Date(g.criadaEm).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</b>
              <small>{mb(g.bytes)}</small>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
