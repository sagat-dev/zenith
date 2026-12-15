import { CartaoAtualizacao } from '../components/Atualizacao'
import { useEffect, useState, type ComponentType, type SVGProps } from 'react'
import './contas.css'
import * as I from '../components/Icones'
import { CartaoObs } from '../components/CartaoObs'
import { AjustesOverlay } from '../components/AjustesOverlay'
import { AjustesFps } from '../components/AjustesFps'
import { ICONE_LOJA } from '../components/IconesLojas'
import { nomeLoja, type Loja } from '../dados'
import { api, msgErro, quandoFoi, useAviso, useProgressoSinc } from '../estado'
import { Toast } from '../components/Base'
import type { EstadoContas, EstadoLoja, ProgressoSinc } from '../../../compartilhado/tipos'

const COM_LOGIN = [
  { loja: 'epic' as const, txt: 'Epic Games', det: 'Biblioteca inteira e instalação pela Epic. A Epic não libera as conquistas para outros apps.' },
  { loja: 'gog' as const, txt: 'GOG', det: 'Biblioteca inteira, conquistas e instalação.' }
]

function Avatar({ src, Ic }: { src?: string | null; Ic: ComponentType<SVGProps<SVGSVGElement>> }) {
  const [quebrou, setQuebrou] = useState(false)
  useEffect(() => setQuebrou(false), [src])
  // imagem ausente, com erro ou que "carrega" vazia (0 px): cai no ícone da loja, como a Epic
  if (src && !quebrou) return <img className="avatar" src={src} alt="" onError={() => setQuebrou(true)} onLoad={(e) => e.currentTarget.naturalWidth === 0 && setQuebrou(true)} referrerPolicy="no-referrer" />
  return <div className="logo"><Ic width={20} height={20} /></div>
}

/** Barra de progresso da sincronização, só para a loja em curso. */
function ProgressoLoja({ prog, loja }: { prog: ProgressoSinc | null; loja: string }) {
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
async function tentar(fn: () => Promise<unknown> | undefined): Promise<string> {
  try {
    await fn()
    return ''
  } catch (e) {
    return msgErro(e)
  }
}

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
  return (
    <div className="conta-login">
      <div className="conta">
        <Avatar src={estado?.avatar} Ic={Ic} />
        <div className="txt">
          <b>{estado?.conectada ? estado.nomePerfil ?? txt : txt}</b>
          <small>
            {estado?.conectada
              ? estado.erro
                ? `Erro na última leitura: ${estado.erro}`
                : estado.ultimaSinc
                  ? `${txt}, lida ${quandoFoi(estado.ultimaSinc)}`
                  : `${txt}, lendo a biblioteca…`
              : det}
          </small>
        </div>
        {estado?.conectada ? (
          <button className="botao fantasma" onClick={async () => setErro(await tentar(() => api()?.contas.desconectarLoja(loja)))}>Desconectar</button>
        ) : (
          <button className="botao primario" onClick={conectar} disabled={ocupado}>{ocupado ? 'Esperando o login…' : 'Entrar'}</button>
        )}
      </div>
      {estado?.conectada && <ProgressoLoja prog={prog} loja={loja} />}
      {erro && <div className="erro-form" role="alert" style={{ marginTop: 8 }}>{erro}</div>}
    </div>
  )
}

const OUTRAS: { loja: Loja; txt: string; det: string; quando: string }[] = [
  { loja: 'ea', txt: 'EA app', det: 'Só jogos instalados e tempo jogado (sem conquistas)', quando: 'Automático' },
  { loja: 'ubisoft', txt: 'Ubisoft Connect', det: 'Só jogos instalados e tempo jogado (sem conquistas)', quando: 'Automático' },
  { loja: 'rockstar', txt: 'Rockstar', det: 'Conquistas por checklist manual', quando: 'Automático' }
]

export function Contas() {
  const [estado, setEstado] = useState<EstadoContas | null>(null)
  const [chave, setChave] = useState('')
  const [steamId, setSteamId] = useState('')
  const [verId, setVerId] = useState(false)
  const [erro, setErro] = useState('')
  const [conectando, setConectando] = useState(false)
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

  const s = estado?.steam
  const Steam = ICONE_LOJA.steam
  return (
    <div className="pagina">
      <div className="cabecalho"><div><h1>Contas e ajustes</h1><p>Conecte as lojas para puxar a biblioteca inteira e as conquistas.</p></div></div>
      <div className="grade-2">
        <div>
          <div className="bloco">
            <h3><Steam width={16} height={16} />Steam<span className="extra">{s?.conectada ? <span className="estado ok">Conectada</span> : 'Não conectada'}</span></h3>
            {s?.conectada ? (
              <>
                <div className="conta">
                  <Avatar src={s.avatar} Ic={Steam} />
                  <div className="txt">
                    <b>{s.nomePerfil ?? 'Conta Steam'}</b>
                    <small>SteamID {s.steamId} · {s.ultimaSinc ? `sincronizado ${quandoFoi(s.ultimaSinc)}` : 'sincronizando pela primeira vez'}</small>
                  </div>
                  <div className="acoes-conta">
                    <button className="botao" onClick={() => agir(() => api()?.contas.sincronizar())} disabled={!!prog}>
                      <I.Sincronizar className={prog ? 'girando' : ''} />{prog ? 'Sincronizando…' : 'Sincronizar tudo'}
                    </button>
                    <button className="botao fantasma" onClick={() => agir(() => api()?.contas.desconectarSteam())}>Desconectar</button>
                  </div>
                </div>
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
          </div>
          <div className="bloco">
            <h3>Epic e GOG</h3>
            <p className="nota-bloco">Abre a página oficial da loja numa janela. O Zenith não vê sua senha: guarda só o acesso que a loja libera, criptografado.</p>
            {COM_LOGIN.map((c) => <ContaLogin key={c.loja} {...c} estado={estado?.[c.loja]} prog={prog} />)}
          </div>
          <ContaXbox estado={estado?.xbox} prog={prog} />
          <div className="bloco">
            <h3>Outras lojas</h3>
            {OUTRAS.map((c) => {
              const Ic = ICONE_LOJA[c.loja]
              return (
                <div className="conta" key={c.loja}>
                  <div className="logo"><Ic width={20} height={20} /></div>
                  <div className="txt"><b>{c.txt}</b><small>{c.det}</small></div>
                  <span className="estado auto" title="Detectado pelos arquivos do PC, sem login"><i className="ponto" />{c.quando}</span>
                </div>
              )
            })}
          </div>
          <Aparencia />
          <div className="bloco">
            <h3><I.Cadeado width={16} height={16} />Privacidade</h3>
            <div className="vazio pequeno">
              <span>
                Chaves e logins ficam criptografados no seu usuário do Windows. O Zenith só conversa com as APIs das próprias lojas; o nome dos
                jogos sem capa vai para a busca pública da Steam, só para achar a arte.
              </span>
            </div>
          </div>
        </div>
        <div>
          <CartaoObs />
          <AjustesOverlay />
          <AjustesFps />
        </div>
      </div>
      <Toast texto={aviso} />
    </div>
  )
}

type ChavePref = 'bandeja' | 'abreComWindows' | 'minimizarAoJogar'
type Prefs = { bandeja: boolean; abreComWindows: boolean; minimizarAoJogar: boolean }

function Opcao({ chave, titulo, det, pref, mudar }: { chave: ChavePref; titulo: string; det: string; pref: Prefs | null; mudar: (c: ChavePref, v: boolean) => void }) {
  return (
    <div className="conta">
      <div className="txt"><b>{titulo}</b><small>{det}</small></div>
      <button
        role="switch"
        aria-checked={!!pref?.[chave]}
        aria-label={titulo}
        className={`chave-liga ${pref?.[chave] ? 'ligada' : ''}`}
        disabled={!pref}
        onClick={() => mudar(chave, !pref?.[chave])}
      >
        <i />
      </button>
    </div>
  )
}

function Aparencia() {
  const [tema, setTema] = useState(() => document.documentElement.dataset.tema ?? 'zenite')
  const escolher = (t: string) => {
    document.documentElement.dataset.tema = t
    localStorage.setItem('zenith:tema', t)
    setTema(t)
  }
  const [pref, setPref] = useState<Prefs | null>(null)
  useEffect(() => {
    api()?.janela.preferencias().then(setPref).catch(() => undefined)
  }, [])
  const [erroPref, setErroPref] = useState('')
  const mudar = async (chave: ChavePref, valor: boolean) => {
    setErroPref('')
    try {
      const r = await api()?.janela.definirPreferencia(chave, valor)
      if (r) setPref(r)
    } catch (e) {
      setErroPref(msgErro(e))
    }
  }
  return (
    <div className="bloco">
      <h3><I.Estrela4 width={16} height={16} />Aparência e sistema</h3>
      <CartaoAtualizacao />
      {erroPref && <div className="erro-form" role="alert">{erroPref}</div>}
      <Opcao pref={pref} mudar={mudar} chave="bandeja" titulo="Fechar vai para a bandeja" det="O Zenith continua contando o tempo de jogo; para sair de vez, use o ícone perto do relógio." />
      <Opcao pref={pref} mudar={mudar} chave="abreComWindows" titulo="Abrir junto com o Windows" det="Começa escondido na bandeja." />
      <Opcao pref={pref} mudar={mudar} chave="minimizarAoJogar" titulo="Esconder o Zenith na bandeja quando um jogo abrir" det="Fica só a janela do jogo; o overlay, a gravação e o contador de FPS continuam funcionando." />
      <div className="conta">
        <div className="txt"><b>Cor de destaque</b><small>Turquesa combina com a logo; azul é o original.</small></div>
        <div className="segmentado" role="radiogroup" aria-label="Cor de destaque">
          {([['zenite', 'Turquesa'], ['azul', 'Azul']] as const).map(([v, t]) => (
            <button key={v} role="radio" aria-checked={tema === v} className={tema === v ? 'ativo' : ''} onClick={() => escolher(v)}>
              <span className={`amostra-cor ${v}`} />{t}
            </button>
          ))}
        </div>
      </div>
    </div>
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
    <div className="bloco">
      <h3><Ic width={16} height={16} />Xbox<span className="extra">{estado?.conectada ? <span className="estado ok">Conectada</span> : 'Não conectada'}</span></h3>
      {estado?.conectada ? (
        <div className="conta-login">
          <div className="conta">
            <Avatar src={estado.avatar} Ic={Ic} />
            <div className="txt">
              <b>{estado.nomePerfil ?? 'Conta Xbox'}</b>
              <small>
                {estado.erro
                  ? `Erro na última leitura: ${estado.erro}`
                  : `${estado.gamerscore != null ? `${estado.gamerscore.toLocaleString('pt-BR')} de gamerscore, ` : ''}${estado.ultimaSinc ? `lida ${quandoFoi(estado.ultimaSinc)}` : 'esperando a primeira leitura'}`}
              </small>
            </div>
            <button className="botao fantasma" onClick={async () => setErro(await tentar(() => api()?.contas.desconectarLoja('xbox')))}>Desconectar</button>
          </div>
          <div className="conta">
            <div className="txt">
              <b>Mostrar jogos do Game Pass</b>
              <small>A Microsoft não diz quais jogos você comprou. Os que estão no Game Pass ficam de fora até você ligar isto; jogos do primeiro Xbox, demos e os que saíram da loja nunca entram.</small>
            </div>
            <button
              role="switch"
              aria-checked={!!estado.incluirGamePass}
              aria-label="Mostrar jogos do Game Pass"
              className={`chave-liga ${estado.incluirGamePass ? 'ligada' : ''}`}
              onClick={async () => setErro(await tentar(() => api()?.contas.incluirGamePassXbox(!estado.incluirGamePass)))}
            >
              <i />
            </button>
          </div>
          <EscolherGamePass />
          <ProgressoLoja prog={prog} loja="xbox" />
          {erro && <div className="erro-form" role="alert">{erro}</div>}
        </div>
      ) : (
        <div className="form-conta">
          <p>
            A Microsoft só libera as conquistas do Xbox para apps registrados. O registro é grátis, leva uns 5 minutos e só precisa ser feito
            uma vez:
          </p>
          <ol className="passos">
            <li>Abra <code>portal.azure.com</code>, entre com a mesma conta do Xbox e procure <b>Registros de aplicativo</b> → <b>Novo registro</b>.</li>
            <li>Nome: <b>Zenith</b>. Em tipos de conta, escolha <b>Somente contas pessoais da Microsoft</b>.</li>
            <li>
              Em URI de redirecionamento, escolha <b>Cliente público/nativo (móvel e área de trabalho)</b> e cole:
              <button className="link" onClick={copiar}>{copiado ? 'copiado' : REDIRECT_XBOX}</button>
            </li>
            <li>Clique em <b>Registrar</b>. Em <b>Autenticação</b>, ligue <b>Permitir fluxos de clientes públicos</b> e salve.</li>
            <li>Copie o <b>ID do aplicativo (cliente)</b> da página Visão geral e cole aqui:</li>
          </ol>
          <label className="campo">
            <I.Chave />
            <input name="xbox-client-id" aria-label="ID do aplicativo (cliente)" placeholder="00000000-0000-0000-0000-000000000000" autoComplete="off" spellCheck={false} value={clientId} onChange={(e) => setClientId(e.target.value)} />
          </label>
          {erro && <div className="erro-form" role="alert">{erro}</div>}
          <button className="botao primario" onClick={conectar} disabled={ocupado || !/^[0-9a-f-]{36}$/i.test(clientId.trim())}>
            {ocupado ? 'Esperando o login…' : 'Entrar com a conta Microsoft'}
          </button>
        </div>
      )}
    </div>
  )
}
