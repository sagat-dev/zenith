// Cartão compartilhável 1200x630 (rota #cartao-perfil). O main abre numa janela escondida e captura quando
// <html data-cartao-pronto="1">. Sem gamertag, sem SteamID, sem e-mail: só nome, frase, números e capas.
import { useEffect, useState } from 'react'
import './perfil.css'
import './cartao.css'
import { LOGO, Capa } from '../components/Base'
import { AvatarPerfil } from '../components/PerfilMini'
import { api } from '../estado'
import type { PerfilCompleto } from '../../../compartilhado/perfilTipos'
import type { JogoUI } from '../../../compartilhado/tipos'

const n = (v: number) => v.toLocaleString('pt-BR')

function capasDoCartao(p: PerfilCompleto): JogoUI[] {
  const fila: (JogoUI | null | undefined)[] = [p.favorito, ...p.vitrine.map((v) => (v.tipo === 'jogo' ? v.jogo : null)), p.resumo.maisJogado, ...p.resumo.recentes]
  const vistos = new Set<string>()
  const r: JogoUI[] = []
  for (const j of fila) {
    if (!j || vistos.has(j.id)) continue
    vistos.add(j.id)
    r.push(j)
    if (r.length === 3) break
  }
  return r
}

/** Espera as imagens da página (com tempo máximo) para a captura não sair com buracos. */
async function imagensProntas(): Promise<void> {
  const esperar = Promise.all(
    [...document.images].map((img) => (img.complete ? Promise.resolve() : new Promise<void>((ok) => { img.onload = img.onerror = () => ok() })))
  )
  await Promise.race([esperar, new Promise((ok) => setTimeout(ok, 7000))])
  try {
    await document.fonts.ready
  } catch {
    /* sem fontes: segue */
  }
}

export function CartaoPerfil() {
  const [p, setP] = useState<PerfilCompleto | null>(null)
  useEffect(() => {
    let vivo = true
    api()?.perfil.ler().then((r) => vivo && setP(r)).catch(() => vivo && setP(null))
    return () => { vivo = false }
  }, [])
  useEffect(() => {
    if (!p) return
    let vivo = true
    // dois quadros depois de montar: as <img> já existem no DOM
    requestAnimationFrame(() => requestAnimationFrame(() => {
      imagensProntas().then(() => vivo && (document.documentElement.dataset.cartaoPronto = '1'))
    }))
    return () => { vivo = false }
  }, [p])
  if (!p) return <div className="cartao-perfil" />
  const r = p.resumo
  const capas = capasDoCartao(p)
  return (
    <div className="cartao-perfil">
      <div className="fundo" aria-hidden="true">
        {p.bannerUrl ? <img src={p.bannerUrl} alt="" /> : p.bannerJogo ? <Capa jogo={p.bannerJogo} tipo="heroi" /> : <div className="listras" />}
      </div>
      <div className="conteudo-cartao">
        <div className="lado-texto">
          <div className="quem">
            <div className="foto"><AvatarPerfil src={p.avatar} nome={p.nome} className="grande" /></div>
            <div className="nomes">
              <h1>{p.nome}</h1>
              {p.frase && <p>{p.frase}</p>}
            </div>
          </div>
          <div className="numeros">
            <div><b>{n(Math.round(r.minutos / 60))}<span>h</span></b><small>jogadas</small></div>
            <div><b>{n(r.jogos)}</b><small>jogos</small></div>
            <div><b>{n(r.jogos100)}</b><small>jogos a 100%</small></div>
            <div><b>{n(r.conquistas)}</b><small>conquistas</small></div>
          </div>
        </div>
        {capas.length > 0 && (
          <div className="lado-capas">
            {capas.map((j) => (
              <div className="capa-cartao" key={j.id}><Capa jogo={j} /></div>
            ))}
          </div>
        )}
      </div>
      <div className="marca-cartao"><img src={LOGO} alt="" /><span>ZENITH</span></div>
    </div>
  )
}
