import { useEffect, useState } from 'react'
import * as I from '../../components/Icones'
import { ICONE_LOJA } from '../../components/IconesLojas'
import { type Loja } from '../../dados'
import { api, msgErro, quandoFoi, useAviso, useProgressoSinc } from '../../estado'
import { Toast } from '../../components/Base'
import type { EstadoContas, EstadoLoja, ProgressoSinc } from '../../../../compartilhado/tipos'
import { Avatar, Cartao, Interruptor, Linha, ProgressoLoja, tentar } from './Base'

const COM_LOGIN = [
  { loja: 'epic' as const, txt: 'Epic Games', det: 'Biblioteca inteira e instalação pela Epic. A Epic não libera as conquistas para outros apps.' },
  { loja: 'gog' as const, txt: 'GOG', det: 'Biblioteca inteira, conquistas e instalação.' }
]

const OUTRAS: { loja: Loja; txt: string; det: string }[] = [
  { loja: 'ea', txt: 'EA app', det: 'Só jogos instalados e tempo jogado (sem conquistas)' },
  { loja: 'ubisoft', txt: 'Ubisoft Connect', det: 'Só jogos instalados e tempo jogado (sem conquistas)' },
  { loja: 'rockstar', txt: 'Rockstar', det: 'Conquistas por checklist manual' }
]

const ESTADO = (c?: boolean) => ({ ligado: !!c, texto: c ? 'Conectada' : 'Não conectada' })

function ContaLogin({ loja, txt, det, estado, prog }: (typeof COM_LOGIN)[number] & { estado?: EstadoLoja; prog: ProgressoSinc | null }) {
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const Ic = ICONE_LOJA[loja]
  async function conectar() {
    setErro('')
    setOcupado(true)
    try {
      const r = await api()?.contas.conectarLoja(loja)
      if (r && !r.ok && r.erro !== 'Login cancelado.') setErro(r.erro ?? 'Não deu certo.')
    } catch (e) {
      setErro(msgErro(e))
    } finally {
      setOcupado(false)
    }
  }
  const conectada = !!estado?.conectada
  return (
    <Cartao
      Ic={Ic}
      nome={txt}
      estado={ESTADO(conectada)}
      acoes={
        conectada ? (
          <button className="botao fantasma" onClick={async () => setErro(await tentar(() => api()?.contas.desconectarLoja(loja)))}>Desconectar</button>
        ) : (
          <button className="botao primario" onClick={conectar} disabled={ocupado}>{ocupado ? 'Esperando o login…' : 'Entrar'}</button>
        )
      }
    >
      {conectada ? (
        <Linha
          titulo={estado?.nomePerfil ?? txt}
          det={estado?.erro ? `Erro na última leitura: ${estado.erro}` : estado?.ultimaSinc ? `Lida ${quandoFoi(estado.ultimaSinc)}` : 'Lendo a biblioteca…'}
         esquerda={<Avatar src={estado?.avatar} Ic={Ic} />} />
      ) : (
        <p className="cfg-texto">{det}</p>
      )}
      {conectada && <ProgressoLoja prog={prog} loja={loja} />}
      {erro && <div className="erro-form" role="alert">{erro}</div>}
    </Cartao>
  )
}

function CartaoSteam({ estado, prog, agir }: { estado: EstadoContas['steam'] | undefined; prog: ProgressoSinc | null; agir: (fn: () => Promise<unknown> | undefined) => Promise<void> }) {
  const [chave, setChave] = useState('')
  const [steamId, setSteamId] = useState('')
  const [verId, setVerId] = useState(false)
  const [erro, setErro] = useState('')
  const [conectando, setConectando] = useState(false)
  const Steam = ICONE_LOJA.steam
  async function conectar() {
    setErro('')
    setConectando(true)
    try {
      const r = await api()?.contas.conectarSteam(chave, steamId || undefined)
      if (r?.ok) setChave('')
      else setErro(r?.erro ?? 'Não deu certo.')
    } catch (e) {
      setErro(msgErro(e))
    } finally {
      setConectando(false)
    }
  }
  const s = estado
  return (
    <Cartao
      Ic={Steam}
      nome="Steam"
      estado={ESTADO(s?.conectada)}
      acoes={
        s?.conectada && (
          <>
            <button className="botao" onClick={() => agir(() => api()?.contas.sincronizar())} disabled={!!prog}>
              <I.Sincronizar className={prog ? 'girando' : ''} />{prog ? 'Sincronizando…' : 'Sincronizar tudo'}
            </button>
            <button className="botao fantasma" onClick={() => agir(() => api()?.contas.desconectarSteam())}>Desconectar</button>
          </>
        )
      }
    >
      {s?.conectada ? (
        <>
          <Linha titulo={s.nomePerfil ?? 'Conta Steam'} det={`SteamID ${s.steamId} · ${s.ultimaSinc ? `sincronizado ${quandoFoi(s.ultimaSinc)}` : 'sincronizando pela primeira vez'}`} esquerda={<Avatar src={s.avatar} Ic={Steam} />} />
          <ProgressoLoja prog={prog} loja="steam" />
        </>
      ) : (
        <div className="form-conta">
          <p>
            Gere a chave grátis em <b>steamcommunity.com/dev/apikey</b> (domínio: <code>localhost</code>) e cole aqui. Ela fica guardada
            criptografada pelo Windows, só neste PC.
          </p>
          <label className="campo">
            <I.Chave />
            <input type="password" name="steam-api-key" aria-label="Chave da Steam Web API" autoComplete="off" spellCheck={false} placeholder="Chave da Steam Web API (32 caracteres)" value={chave} onChange={(e) => setChave(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && conectar()} />
          </label>
          {verId ? (
            <label className="campo">
              <I.Usuario />
              <input name="steamid64" aria-label="SteamID64" autoComplete="off" spellCheck={false} inputMode="numeric" placeholder="SteamID64 (17 números)" value={steamId} onChange={(e) => setSteamId(e.target.value)} />
            </label>
          ) : (
            <button className="link" onClick={() => setVerId(true)}>Usar outra conta que não a logada na Steam deste PC</button>
          )}
          {erro && <div className="erro-form" role="alert">{erro}</div>}
          <button className="botao primario" onClick={conectar} disabled={conectando || chave.trim().length < 32}>
            {conectando ? 'Conferindo…' : 'Conectar Steam'}
          </button>
        </div>
      )}
    </Cartao>
  )
}

/** Lista dos jogos do Game Pass para ele marcar os que comprou (a Microsoft não informa). */
function EscolherGamePass() {
  const [aberto, setAberto] = useState(false)
  const [lista, setLista] = useState<{ titleId: string; nome: string; capa?: string; possuido: boolean }[]>([])
  const [filtro, setFiltro] = useState('')
  const carregar = () => api()?.contas.gamePassXbox().then((l) => setLista(l ?? [])).catch(() => undefined)
  useEffect(() => {
    carregar()
    return api()?.contas.aoMudar(() => carregar())
  }, [])
  if (!lista.length) return null
  const f = filtro.trim().toLowerCase()
  const vis = f ? lista.filter((t) => t.nome.toLowerCase().includes(f)) : lista
  const marcar = (t: { titleId: string; possuido: boolean }) => {
    setLista((l) => l.map((x) => (x.titleId === t.titleId ? { ...x, possuido: !t.possuido } : x)))
    api()?.contas.marcarPossuidoXbox(t.titleId, !t.possuido)?.catch(() => setLista((l) => l.map((x) => (x.titleId === t.titleId ? { ...x, possuido: t.possuido } : x))))
  }
  return (
    <div className="gp-escolha">
      <button className="link" aria-expanded={aberto} onClick={() => setAberto(!aberto)}>Escolher os que você comprou ({lista.length})</button>
      {aberto && (
        <>
          <p className="gp-dica">Marque os jogos do Game Pass que são seus. Eles ficam na biblioteca mesmo sem o Game Pass.</p>
          <label className="campo">
            <input aria-label="Filtrar jogos" placeholder="Filtrar" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
          </label>
          <div className="gp-lista">
            {vis.map((t) => (
              <button type="button" key={t.titleId} className={`item-check ${t.possuido ? 'marcado' : ''}`} aria-pressed={t.possuido} onClick={() => marcar(t)}>
                <span className="caixa-marcar">{t.possuido && <I.Check />}</span>
                {t.capa ? <img src={t.capa} alt="" width={34} height={34} loading="lazy" decoding="async" style={{ objectFit: 'cover', borderRadius: 6 }} /> : <span />}
                <div><b>{t.nome}</b></div>
                <span />
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  )
}

const REDIRECT_XBOX = 'https://login.microsoftonline.com/common/oauth2/nativeclient'

/** Xbox: precisa de um "aplicativo" dele no Azure (grátis). Mostra o passo a passo até ter o ID. */
function ContaXbox({ estado, prog }: { estado?: EstadoLoja & { gamerscore?: number; clientId?: string; incluirGamePass?: boolean }; prog: ProgressoSinc | null }) {
  const [clientId, setClientId] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [erro, setErro] = useState('')
  const [copiado, setCopiado] = useState(false)
  const Ic = ICONE_LOJA.xbox
  useEffect(() => setClientId((c) => c || estado?.clientId || ''), [estado?.clientId])
  async function conectar() {
    setErro('')
    setOcupado(true)
    try {
      const r = await api()?.contas.conectarXbox(clientId.trim())
      if (r && !r.ok && r.erro !== 'Login cancelado.') setErro(r.erro ?? 'Não deu certo.')
    } catch (e) {
      setErro(msgErro(e))
    } finally {
      setOcupado(false)
    }
  }
  const copiar = () => {
    navigator.clipboard.writeText(REDIRECT_XBOX)
    setCopiado(true)
    setTimeout(() => setCopiado(false), 1500)
  }
  return (
    <Cartao
      Ic={Ic}
      nome="Xbox"
      estado={ESTADO(estado?.conectada)}
      acoes={estado?.conectada && <button className="botao fantasma" onClick={async () => setErro(await tentar(() => api()?.contas.desconectarLoja('xbox')))}>Desconectar</button>}
    >
      {estado?.conectada ? (
        <>
          <Linha
            titulo={estado.nomePerfil ?? 'Conta Xbox'}
            det={
              estado.erro
                ? `Erro na última leitura: ${estado.erro}`
                : `${estado.gamerscore != null ? `${estado.gamerscore.toLocaleString('pt-BR')} de gamerscore, ` : ''}${estado.ultimaSinc ? `lida ${quandoFoi(estado.ultimaSinc)}` : 'esperando a primeira leitura'}`
            }
           esquerda={<Avatar src={estado.avatar} Ic={Ic} />} />
          <Linha titulo="Mostrar jogos do Game Pass" det="A Microsoft não diz quais jogos você comprou. Os que estão no Game Pass ficam de fora até você ligar isto; jogos do primeiro Xbox, demos e os que saíram da loja nunca entram.">
            <Interruptor ligado={!!estado.incluirGamePass} rotulo="Mostrar jogos do Game Pass" onClick={async () => setErro(await tentar(() => api()?.contas.incluirGamePassXbox(!estado.incluirGamePass)))} />
          </Linha>
          <EscolherGamePass />
          <ProgressoLoja prog={prog} loja="xbox" />
          {erro && <div className="erro-form" role="alert">{erro}</div>}
        </>
      ) : (
        <div className="form-conta">
          <p>A Microsoft só libera as conquistas do Xbox para apps registrados. O registro é grátis, leva uns 5 minutos e só precisa ser feito uma vez.</p>
          <details className="cfg-detalhes">
            <summary>Como registrar o app no Azure</summary>
            <ol className="passos">
              <li>Abra <code>portal.azure.com</code>, entre com a mesma conta do Xbox e procure <b>Registros de aplicativo</b> → <b>Novo registro</b>.</li>
              <li>Nome: <b>Zenith</b>. Em tipos de conta, escolha <b>Somente contas pessoais da Microsoft</b>.</li>
              <li>
                Em URI de redirecionamento, escolha <b>Cliente público/nativo (móvel e área de trabalho)</b> e cole:
                <button className="link" onClick={copiar}>{copiado ? 'copiado' : REDIRECT_XBOX}</button>
              </li>
              <li>Clique em <b>Registrar</b>. Em <b>Autenticação</b>, ligue <b>Permitir fluxos de clientes públicos</b> e salve.</li>
              <li>Copie o <b>ID do aplicativo (cliente)</b> da página Visão geral e cole abaixo.</li>
            </ol>
          </details>
          <label className="campo">
            <I.Chave />
            <input name="xbox-client-id" aria-label="ID do aplicativo (cliente)" placeholder="ID do aplicativo: 00000000-0000-0000-0000-000000000000" autoComplete="off" spellCheck={false} value={clientId} onChange={(e) => setClientId(e.target.value)} />
          </label>
          {erro && <div className="erro-form" role="alert">{erro}</div>}
          <button className="botao primario" onClick={conectar} disabled={ocupado || !/^[0-9a-f-]{36}$/i.test(clientId.trim())}>
            {ocupado ? 'Esperando o login…' : 'Entrar com a conta Microsoft'}
          </button>
        </div>
      )}
    </Cartao>
  )
}

export function SecaoLojas() {
  const [estado, setEstado] = useState<EstadoContas | null>(null)
  const prog = useProgressoSinc()
  const [aviso, setAviso] = useAviso()

  useEffect(() => {
    let vivo = true
    const carregar = () => {
      api()?.contas.estado().then((e) => vivo && setEstado(e)).catch((e) => vivo && setAviso(`Não consegui ler as contas: ${msgErro(e)}`))
    }
    carregar()
    const a = api()?.contas.aoMudar(carregar)
    return () => {
      vivo = false
      a?.()
    }
  }, [setAviso])

  /** Ação do usuário (sincronizar, desconectar...): erro vira aviso em vez de promessa solta. */
  const agir = async (fn: () => Promise<unknown> | undefined) => {
    const e = await tentar(fn)
    if (e) setAviso(e)
  }

  return (
    <>
      <p className="cfg-intro">Conecte as lojas para puxar a biblioteca inteira e as conquistas. Epic e GOG abrem a página oficial da loja numa janela: o Zenith não vê sua senha, guarda só o acesso que a loja libera, criptografado.</p>
      <CartaoSteam estado={estado?.steam} prog={prog} agir={agir} />
      {COM_LOGIN.map((c) => <ContaLogin key={c.loja} {...c} estado={estado?.[c.loja]} prog={prog} />)}
      <ContaXbox estado={estado?.xbox} prog={prog} />
      <Cartao Ic={I.Grade4} nome="Outras lojas" estado={{ ligado: true, texto: 'Detectadas sozinhas' }}>
        {OUTRAS.map((c) => {
          const Ic = ICONE_LOJA[c.loja]
          return (
            <Linha key={c.loja} titulo={c.txt} det={c.det} esquerda={<div className="logo"><Ic width={20} height={20} /></div>} />
          )
        })}
      </Cartao>
      <Toast texto={aviso} />
    </>
  )
}
