import { useEffect, useMemo, useState } from 'react'
import type { ConquistaSteamAlvo, JogoUI, Pareamento, ResultadoEnvioSteam } from '../../../compartilhado/tipos'
import { Capa } from '../components/Base'
import * as I from '../components/Icones'
import { ICONE_LOJA } from '../components/IconesLojas'
import { api, msgErro } from '../estado'
import { nomeLoja } from '../dados'


/** Confiança a partir da qual o par já vem marcado. Abaixo disso ele confere e marca à mão. */
const CERTO = 0.85

export function Levar({ jogo, voltar }: { jogo?: JogoUI; voltar: () => void }) {
  const [dados, setDados] = useState<Pareamento | null>(null)
  const [erro, setErro] = useState('')
  const [marcados, setMarcados] = useState<Set<string>>(new Set())
  const [filtro, setFiltro] = useState('')
  const [enviando, setEnviando] = useState(false)
  const [resultado, setResultado] = useState<ResultadoEnvioSteam | null>(null)
  const [confirmar, setConfirmar] = useState(false)

  useEffect(() => {
    if (!jogo) return
    let cancelado = false
    setDados(null)
    setErro('')
    Promise.resolve(api()?.levar.preparar(jogo.id))
      .then((p) => {
        if (cancelado || !p) return
        setDados(p)
        // Na checklist manual o que ele já marcou volta marcado; nos pares da loja, só os certos.
        const ini = p.origem === 'manual' ? p.pares.map((x) => x.steam.apiNome) : p.pares.filter((x) => x.confianca >= CERTO).map((x) => x.steam.apiNome)
        setMarcados(new Set(ini))
      })
      .catch((e) => !cancelado && setErro(msgErro(e)))
    return () => {
      cancelado = true
    }
  }, [jogo?.id])

  const manual = dados?.origem === 'manual'
  const jaTem = useMemo(() => new Set(dados?.todasSteam.filter((c) => c.jaTem).map((c) => c.apiNome)), [dados])
  const aEnviar = [...marcados].filter((n) => !jaTem.has(n))

  const alternar = (n: string) => {
    if (jaTem.has(n)) return
    const s = new Set(marcados)
    if (s.has(n)) s.delete(n)
    else s.add(n)
    setMarcados(s)
    // efeito colateral fora do updater (o React pode chamar o updater duas vezes em modo estrito)
    if (manual && jogo) Promise.resolve(api()?.levar.salvarChecklist(jogo.id, [...s])).catch((e) => setErro(msgErro(e, 'Não consegui salvar a lista.')))
  }

  async function enviar() {
    if (!jogo || !aEnviar.length) return
    setConfirmar(false)
    setEnviando(true)
    setResultado(null)
    try {
      const r = await api()?.levar.enviar(jogo.id, aEnviar)
      if (r) setResultado(r)
      if (r?.ok) {
        const p = await api()?.levar.preparar(jogo.id)
        if (p) setDados(p)
      }
    } catch (e) {
      setErro(msgErro(e, 'Não consegui enviar.'))
    } finally {
      setEnviando(false)
    }
  }

  if (!jogo) return <div className="pagina"><p className="vazio-texto">Jogo não encontrado.</p></div>
  if (jogo.loja === 'steam')
    return (
      <div className="pagina">
        <div className="vazio-grande ja-steam">
          <b>{jogo.nome} já é da Steam.</b>
          <span>Esta tela serve para jogos de outras lojas (Epic, GOG, Xbox) que você também tem na Steam.</span>
          <button className="botao" onClick={voltar}>Voltar ao jogo</button>
        </div>
      </div>
    )
  const IcLoja = ICONE_LOJA[jogo.loja]

  return (
    <div className="pagina levar">
      <div className="cabecalho">
        <div className="levar-titulo">
          <div className="mini-capa"><Capa jogo={jogo} /></div>
          <div>
            <h1>Levar conquistas para a Steam</h1>
            <p>
              {jogo.nome}, de <b>{manual ? 'uma checklist sua' : nomeLoja(jogo.loja)}</b> para a <b>Steam</b>
            </p>
          </div>
        </div>
        <div className="acoes">
          {!(dados && !dados.steamAppId) && <button className="botao fantasma" onClick={voltar}>Voltar ao jogo</button>}
          {!(dados && !dados.steamAppId) && (
            <button className="botao primario grande" disabled={!dados?.temNaSteam || !aEnviar.length || enviando} onClick={() => setConfirmar(true)}>
              <I.Sincronizar className={enviando ? 'girando' : ''} />
              {enviando ? 'Enviando…' : aEnviar.length ? `Enviar ${aEnviar.length} para a Steam` : 'Nada para enviar'}
            </button>
          )}
        </div>
      </div>

      {confirmar && (
        <div className="aviso-caixa confirmar" role="alertdialog" aria-label="Confirmar envio">
          <I.Info />
          <div>
            <b>Marcar {aEnviar.length} {aEnviar.length === 1 ? 'conquista' : 'conquistas'} na sua conta Steam?</b> A Steam vai mostrar você jogando {jogo.nome} por alguns segundos.
            A data vai ser a de hoje, e isso não tem como desfazer pelo Zenith.
          </div>
          <div className="botoes">
            <button className="botao fantasma" onClick={() => setConfirmar(false)}>Cancelar</button>
            <button className="botao primario" onClick={enviar} autoFocus>Marcar na Steam</button>
          </div>
        </div>
      )}

      {resultado && (
        <div className={`aviso-caixa ${resultado.ok ? 'ok' : 'erro'}`} role="status">
          <I.Info />
          <div>
            {resultado.ok ? (
              <>
                <b>Pronto: {resultado.marcadas.length} marcadas na Steam.</b>
                {resultado.jaTinha.length > 0 && ` ${resultado.jaTinha.length} você já tinha.`}
                {resultado.naoExistem.length > 0 && ` ${resultado.naoExistem.length} não existem mais no jogo.`}
              </>
            ) : (
              <><b>Não deu certo.</b> {resultado.erro ?? 'Erro desconhecido.'}</>
            )}
          </div>
        </div>
      )}

      {erro && <div className="aviso-caixa erro"><I.Info /><div>{erro}</div></div>}
      {!dados && !erro && <div className="carregando-bloco">Lendo as conquistas da Steam…</div>}

      {dados && !dados.steamAppId && (
        <div className="vazio">
          <I.Lupa />
          <b>Não achei {jogo.nome} na Steam</b>
          <span>
            Só dá para levar conquistas para um jogo que exista na Steam com o mesmo nome. Se ele tiver outro nome lá, renomeie o jogo aqui (dois cliques no título) e tente de novo.
          </span>
          <button className="botao" style={{ marginTop: 6 }} onClick={voltar}>Voltar ao jogo</button>
        </div>
      )}

      {dados?.steamAppId && (
        <>
          {!dados.temNaSteam && (
            <div className="aviso-caixa erro">
              <I.Info />
              <div><b>Você não tem {jogo.nome} na sua conta Steam.</b> A Steam só aceita conquistas de jogos da sua biblioteca. Dá para montar a lista agora e enviar depois de comprar.</div>
            </div>
          )}
          <div className="aviso-caixa">
            <I.Info />
            <div>
              {manual ? (
                <>
                  <b>{nomeLoja(jogo.loja)} não libera as conquistas.</b> Marque na lista abaixo o que você já fez; ela fica salva. Marque só o que você fez de verdade.
                </>
              ) : (
                <>
                  <b>Confira os pares antes de enviar.</b> Os pares certos já vêm marcados; os que estão em dúvida, você marca à mão. A Steam precisa estar aberta.
                </>
              )}
            </div>
          </div>

          {manual ? (
            <Checklist todas={dados.todasSteam} marcados={marcados} alternar={alternar} filtro={filtro} setFiltro={setFiltro} />
          ) : (
            <div className="bloco">
              <div className="cabeca-pares" aria-hidden="true"><span /><span>{nomeLoja(jogo.loja)}</span><span /><span>Steam</span></div>
              {dados.pares.length === 0 && <p className="vazio-texto">Nenhuma conquista feita em {nomeLoja(jogo.loja)} bateu com as da Steam.</p>}
              {dados.pares.map((p) => {
                const n = p.steam.apiNome
                const tem = jaTem.has(n)
                const on = tem || marcados.has(n)
                return (
                  <button type="button" className={`par ${on ? 'marcado' : ''} ${tem ? 'feito' : ''}`} key={n} onClick={() => alternar(n)} aria-pressed={on} disabled={tem}>
                    <span className="caixa-marcar">{on && <I.Check />}</span>
                    <div className="lado-conq">
                      <span className="icone-conq loja">{IcLoja && <IcLoja />}</span>
                      <div><b>{p.origem?.nome}</b><small>{p.origem?.descricao}</small></div>
                    </div>
                    <span className="seta"><I.Seta width={18} height={18} /></span>
                    <div className="lado-conq">
                      <IconeSteam c={p.steam} />
                      <div>
                        <b>{p.steam.nome}</b>
                        <small>
                          {tem ? 'Você já tem na Steam' : p.confianca >= CERTO ? <span className="confianca">Par certo</span> : <span className="confianca media">Confira o par</span>}
                        </small>
                      </div>
                    </div>
                  </button>
                )
              })}
              {dados.semPar.length > 0 && (
                <details className="sem-par">
                  <summary>{dados.semPar.length} feitas em {nomeLoja(jogo.loja)} sem par na Steam</summary>
                  <ul>{dados.semPar.map((o) => o && <li key={o.apiNome}>{o.nome}</li>)}</ul>
                </details>
              )}
            </div>
          )}
        </>
      )}
    </div>
  )
}

function IconeSteam({ c }: { c: ConquistaSteamAlvo }) {
  return c.icone ? <img className="icone-conq" src={c.icone} alt="" loading="lazy" /> : <span className="icone-conq"><I.Trofeu /></span>
}

function Checklist(p: { todas: ConquistaSteamAlvo[]; marcados: Set<string>; alternar: (n: string) => void; filtro: string; setFiltro: (s: string) => void }) {
  const f = p.filtro.trim().toLowerCase()
  const lista = p.todas.filter((c) => !f || c.nome.toLowerCase().includes(f) || c.descricao.toLowerCase().includes(f))
  const feitas = p.todas.filter((c) => c.jaTem || p.marcados.has(c.apiNome)).length
  return (
    <div className="bloco">
      <div className="checklist-topo">
        <span>{feitas} de {p.todas.length} marcadas</span>
        <label className="busca">
          <I.Lupa />
          <input aria-label="Filtrar conquistas" placeholder="Filtrar conquistas" value={p.filtro} onChange={(e) => p.setFiltro(e.target.value)} />
        </label>
      </div>
      <div className="checklist">
        {lista.length === 0 && <p className="vazio-texto">{p.todas.length === 0 ? 'Esse jogo não tem conquistas na Steam.' : 'Nada encontrado com esse filtro.'}</p>}
        {lista.map((c) => {
          const on = c.jaTem || p.marcados.has(c.apiNome)
          return (
            <button type="button" key={c.apiNome} className={`item-check ${on ? 'marcado' : ''} ${c.jaTem ? 'feito' : ''}`} onClick={() => p.alternar(c.apiNome)} aria-pressed={on} disabled={c.jaTem}>
              <span className="caixa-marcar">{on && <I.Check />}</span>
              <IconeSteam c={c} />
              <div>
                <b>{c.nome}</b>
                <small>{c.jaTem ? 'Você já tem na Steam' : c.descricao || (c.oculta ? 'Conquista secreta' : '')}</small>
              </div>
              {c.pct != null && <span className="raridade">{c.pct.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%</span>}
            </button>
          )
        })}
      </div>
    </div>
  )
}
