// Gravação pelo OBS (obs-websocket v5). O Zenith abre o OBS com perfil/coleção próprios "Zenith" e
// guarda tudo em Vídeos\Zenith\<jogo>\. Nome do arquivo:
//   vídeo   "<Jogo> AAAA-MM-DD HH-MM-SS.mp4"
//   replay  "<Jogo> Replay AAAA-MM-DD HH-MM-SS.mp4"
//   print   "<Jogo> Print AAAA-MM-DD HH-MM-SS.png"
// A senha do websocket nunca é guardada nem logada: é lida do config.json do OBS a cada conexão.
import { spawn, execFile, execFileSync } from 'child_process'
import { randomBytes } from 'crypto'
import { existsSync } from 'fs'
import { mkdir, readFile, stat, writeFile } from 'fs/promises'
import { basename, dirname, extname, join } from 'path'
import { OBSWebSocket } from 'obs-websocket-js'
import type { EstadoObs, Gravacao } from '../compartilhado/tipos'
import { ajuste } from './banco'
import { avisarTodos } from './ipc'
import { dormir, gravacoesDaPasta, gravacoesDoJogo, jogoAtual, moverArquivo, nomeArquivo, nomeDoJogo, pastaDoJogo, pastaGravacoes, sanitizar, carimbo, tipoDoArquivo } from './gravador/arquivos'

// Reexportados para quem (e os testes) já importava daqui.
export { dormir, gravacoesDaPasta, gravacoesDoJogo, jogoAtual, moverArquivo, nomeArquivo, nomeDoJogo, pastaDoJogo, pastaGravacoes, sanitizar, carimbo, tipoDoArquivo }

type Resultado = { ok: boolean; erro?: string; arquivo?: string }

const EXE_PADRAO = 'C:\\Program Files\\obs-studio\\bin\\64bit\\obs64.exe'
const CFG_WS = () => join(process.env.APPDATA ?? '', 'obs-studio', 'plugin_config', 'obs-websocket', 'config.json')
const DICA_LIGAR = 'Ligue o OBS no Zenith: Contas e ajustes > Gravação > Preparar o OBS'

// ---------- localizar / estado do processo ----------
// O estado é consultado várias vezes por segundo: o resultado da busca no registro fica em cache (o `reg` bloqueava o main).
let cacheObs: { exe: string | null; em: number } | null = null

export function acharObs(): string | null {
  if (existsSync(EXE_PADRAO)) return EXE_PADRAO
  if (cacheObs && (cacheObs.exe ? existsSync(cacheObs.exe) : Date.now() - cacheObs.em < 60_000)) return cacheObs.exe
  const exe = procurarObsNoRegistro()
  cacheObs = { exe, em: Date.now() }
  return exe
}

function procurarObsNoRegistro(): string | null {
  try {
    // HKLM\SOFTWARE\OBS Studio, valor padrão = pasta de instalação
    const out = execFileSync('reg', ['query', 'HKLM\\SOFTWARE\\OBS Studio', '/ve'], { encoding: 'utf8', windowsHide: true })
    const m = out.match(/REG_SZ\s+(.+)/)
    const exe = m && join(m[1].trim(), 'bin', '64bit', 'obs64.exe')
    if (exe && existsSync(exe)) return exe
  } catch {
    /* sem a chave */
  }
  return null
}

export function obsAberto(): Promise<boolean> {
  return new Promise((resolve) => {
    execFile('tasklist', ['/FI', 'IMAGENAME eq obs64.exe', '/NH'], { windowsHide: true, encoding: 'utf8' }, (err, out) => resolve(!err && /obs64\.exe/i.test(out)))
  })
}

// ---------- config do websocket ----------
interface ConfigWs { server_enabled?: boolean; server_port?: number; auth_required?: boolean; server_password?: string; [k: string]: unknown }

async function lerConfig(caminho: string): Promise<ConfigWs | null> {
  try {
    return JSON.parse((await readFile(caminho, 'utf8')).replace(/^\uFEFF/, '')) as ConfigWs
  } catch {
    return null
  }
}

/** Liga o websocket no config.json do OBS. Só com o OBS fechado (senão ele sobrescreve ao sair). */
export async function prepararObs(
  opc: { caminhoConfig?: string; aberto?: () => Promise<boolean> } = {}
): Promise<{ ok: boolean; erro?: string }> {
  const caminho = opc.caminhoConfig ?? CFG_WS()
  if (await (opc.aberto ?? obsAberto)()) return { ok: false, erro: 'Feche o OBS e tente de novo' }
  let cfg: ConfigWs = {}
  if (existsSync(caminho)) {
    // config.json existe mas não lê: não sobrescreve (perderia as configurações do websocket do usuário)
    const lido = await lerConfig(caminho)
    if (!lido) return { ok: false, erro: `O arquivo de configuração do OBS está ilegível (${caminho}). Não mexi nele; conserte ou apague esse arquivo e tente de novo.` }
    cfg = lido
  }
  cfg.server_enabled = true
  if (!cfg.server_port) cfg.server_port = 4455
  if (!cfg.server_password) {
    cfg.server_password = randomBytes(15).toString('base64url').slice(0, 20)
    cfg.auth_required = true
  }
  if (cfg.auth_required === undefined) cfg.auth_required = true
  try {
    await mkdir(dirname(caminho), { recursive: true })
    await writeFile(caminho, JSON.stringify(cfg, null, 2) + '\n', 'utf8')
  } catch (e) {
    return { ok: false, erro: `Não consegui gravar a configuração do OBS: ${(e as Error).message}` }
  }
  emitirMudou()
  return { ok: true }
}

// O mesmo arquivo pode chegar por dois caminhos (retorno do StopRecord e evento STOPPED): guarda uma vez só.
const guardados = new Map<string, Promise<Resultado>>()

function guardar(origem: string, tipo: Gravacao['tipo']): Promise<Resultado> {
  const chave = origem.toLowerCase()
  const antes = guardados.get(chave)
  if (antes) return antes
  const p = guardarUmaVez(origem, tipo)
  guardados.set(chave, p)
  void p.finally(() => setTimeout(() => guardados.delete(chave), 60_000).unref())
  return p
}

async function guardarUmaVez(origem: string, tipo: Gravacao['tipo']): Promise<Resultado> {
  try {
    const j = jogoAtual()
    const ext = extname(origem) || (tipo === 'print' ? '.png' : '.mp4')
    let dest = join(pastaDoJogo(j.nome), nomeArquivo(j.nome, tipo, new Date(), ext))
    if (existsSync(dest)) dest = dest.replace(/(\.[^.]+)$/, ` (2)$1`)
    if (origem !== dest) await moverArquivo(origem, dest)
    const st = await stat(dest)
    const g: Gravacao = { arquivo: dest, nome: basename(dest), tipo, criadaEm: st.mtimeMs, bytes: st.size }
    avisarTodos('obs:salvou', { ...g, jogoId: j.id })
    emitirMudou()
    return { ok: true, arquivo: dest }
  } catch (e) {
    return { ok: false, erro: `Não consegui guardar o arquivo: ${(e as Error).message}` }
  }
}

// ---------- estado ----------
let obs: OBSWebSocket | null = null
let conectado = false
let doZenith = false
let gravando = false
let gravandoDesde: number | undefined
let replayAtivo = false
let ultimoErro: string | undefined
let ultimoReplay: string | null = null

function lerEstadoSync(aberto: boolean): EstadoObs {
  return {
    instalado: !!acharObs(),
    aberto,
    websocketLigado: !!cacheWs,
    conectado,
    gravando,
    gravandoDesde,
    replayAtivo,
    doZenith,
    pastaGravacoes: pastaGravacoes(),
    erro: ultimoErro,
    motor: 'obs',
    ffmpeg: false,
    replaySegundos: replaySegundosAjuste(),
    replayLigado: replayAtivo
  }
}
let cacheWs = false

function replaySegundosAjuste(): number {
  return Math.min(300, Math.max(5, Number(ajuste('gravacao:replay_s')) || 30))
}

export async function estadoObs(): Promise<EstadoObs> {
  const aberto = await obsAberto()
  cacheWs = !!(await lerConfig(CFG_WS()))?.server_enabled
  if (!aberto && conectado) marcarDesconectado()
  return lerEstadoSync(aberto)
}

function emitirMudou(): void {
  estadoObs().then((e) => {
    avisarTodos('obs:mudou', e)
    void import('./overlay').then((o) => o.indicadorGravacao(e.gravando, e.gravandoDesde)).catch(() => undefined)
  }).catch(() => undefined)
}

function marcarDesconectado(): void {
  conectado = false
  gravando = false
  gravandoDesde = undefined
  replayAtivo = false
  doZenith = false
}

// ---------- conexão ----------
let conectando: Promise<void> | null = null

async function tentarConectar(): Promise<boolean> {
  const cfg = await lerConfig(CFG_WS())
  if (!cfg?.server_enabled) throw new Error(DICA_LIGAR)
  const cli = new OBSWebSocket()
  try {
    await cli.connect(`ws://127.0.0.1:${cfg.server_port ?? 4455}`, cfg.auth_required === false ? undefined : cfg.server_password)
  } catch {
    try { await cli.disconnect() } catch { /* nada */ }
    return false
  }
  obs = cli
  conectado = true
  ligarEventos(cli)
  return true
}

function ligarEventos(cli: OBSWebSocket): void {
  cli.on('ConnectionClosed', () => {
    if (obs === cli) {
      obs = null
      marcarDesconectado()
      emitirMudou()
    }
  })
  cli.on('RecordStateChanged', (e) => {
    if (e.outputState === 'OBS_WEBSOCKET_OUTPUT_STARTED') {
      gravando = true
      gravandoDesde = Date.now()
      emitirMudou()
    } else if (e.outputState === 'OBS_WEBSOCKET_OUTPUT_STOPPED') {
      gravando = false
      gravandoDesde = undefined
      emitirMudou()
      // quem chamou parar() guarda o arquivo; aqui só quando parou por fora (botão do OBS)
      if (e.outputPath && !paradaPeloZenith) void guardar(e.outputPath, 'video')
    }
  })
  cli.on('ReplayBufferStateChanged', (e) => {
    if (e.outputState === 'OBS_WEBSOCKET_OUTPUT_STARTED') replayAtivo = true
    else if (e.outputState === 'OBS_WEBSOCKET_OUTPUT_STOPPED') replayAtivo = false
    else return
    emitirMudou()
  })
  cli.on('ReplayBufferSaved', (e) => {
    ultimoReplay = e.savedReplayPath
    resolverReplay?.(e.savedReplayPath)
  })
}
let paradaPeloZenith = false
let resolverReplay: ((c: string) => void) | null = null

export async function garantirConexao(): Promise<void> {
  if (conectado && obs) return
  if (conectando) return conectando
  conectando = (async () => {
    const exe = acharObs()
    if (!exe) throw new Error('OBS não encontrado neste PC.')
    const cfg = await lerConfig(CFG_WS())
    if (!cfg?.server_enabled) throw new Error(DICA_LIGAR)
    let abriuAgora = false
    if (!(await obsAberto())) {
      spawn(exe, ['--minimize-to-tray', '--disable-shutdown-check', '--profile', 'Zenith', '--collection', 'Zenith'], {
        cwd: dirname(exe),
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      }).unref()
      abriuAgora = true
      doZenith = true
    }
    let ok = false
    for (let i = 0; i < 20 && !ok; i++) {
      ok = await tentarConectar()
      if (!ok) await dormir(1000)
    }
    if (!ok) throw new Error('Não consegui falar com o OBS. Confira se o OBS abriu e tente de novo.')
    if (abriuAgora) await prepararPerfil()
    else {
      try {
        const p = await obs!.call('GetProfileList')
        doZenith = p.currentProfileName === 'Zenith'
      } catch { /* ok */ }
    }
    try {
      const s = await obs!.call('GetReplayBufferStatus')
      replayAtivo = s.outputActive
      const r = await obs!.call('GetRecordStatus')
      gravando = r.outputActive
    } catch { /* ok */ }
    emitirMudou()
  })()
  try {
    await conectando
  } finally {
    conectando = null
  }
}

/** Primeira conexão num OBS aberto pelo Zenith: perfil e coleção "Zenith". */
async function prepararPerfil(): Promise<void> {
  const o = obs!
  try {
    const perfis = await o.call('GetProfileList')
    if (!perfis.profiles.includes('Zenith')) await o.call('CreateProfile', { profileName: 'Zenith' })
    else if (perfis.currentProfileName !== 'Zenith') await o.call('SetCurrentProfile', { profileName: 'Zenith' })
    const par = (parameterCategory: string, parameterName: string, parameterValue: string) =>
      o.call('SetProfileParameter', { parameterCategory, parameterName, parameterValue })
    await par('Output', 'Mode', 'Simple')
    await par('SimpleOutput', 'FilePath', join(pastaGravacoes(), '_obs'))
    await par('SimpleOutput', 'RecFormat2', 'fragmented_mp4')
    await par('SimpleOutput', 'RecQuality', 'Small')
    await par('SimpleOutput', 'RecEncoder', 'amd')
    await par('SimpleOutput', 'RecRB', 'true')
    await par('SimpleOutput', 'RecRBTime', String(replaySegundosAjuste()))
    await mkdir(join(pastaGravacoes(), '_obs'), { recursive: true })

    const cols = await o.call('GetSceneCollectionList')
    let criada = false
    if (!cols.sceneCollections.includes('Zenith')) {
      await o.call('CreateSceneCollection', { sceneCollectionName: 'Zenith' })
      criada = true
      await dormir(1500)
    } else if (cols.currentSceneCollectionName !== 'Zenith') {
      await o.call('SetCurrentSceneCollection', { sceneCollectionName: 'Zenith' })
      await dormir(1500)
    }
    if (criada) {
      let cena = ''
      try { cena = (await o.call('GetCurrentProgramScene')).currentProgramSceneName } catch { /* sem cena */ }
      if (!cena) {
        cena = 'Cena'
        await o.call('CreateScene', { sceneName: cena })
        await o.call('SetCurrentProgramScene', { sceneName: cena })
      }
      await o.call('CreateInput', { sceneName: cena, inputName: 'Jogo', inputKind: 'game_capture', inputSettings: { capture_mode: 'any_fullscreen' }, sceneItemEnabled: true })
      await o.call('CreateInput', { sceneName: cena, inputName: 'Som do PC', inputKind: 'wasapi_output_capture', inputSettings: {}, sceneItemEnabled: true })
    }
    try {
      await o.call('StartReplayBuffer')
      replayAtivo = true
    } catch { /* já ativo */ }
  } catch (e) {
    ultimoErro = `OBS aberto, mas não consegui montar o perfil Zenith: ${(e as Error).message}`
  }
}

// ---------- ações ----------
function msg(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

export async function gravar(): Promise<{ ok: boolean; erro?: string }> {
  try {
    await garantirConexao()
    await obs!.call('StartRecord')
    return { ok: true }
  } catch (e) {
    return { ok: false, erro: msg(e) }
  }
}

export async function parar(): Promise<Resultado> {
  try {
    await garantirConexao()
    paradaPeloZenith = true
    try {
      const r = await obs!.call('StopRecord')
      gravando = false
      gravandoDesde = undefined
      if (!r.outputPath) return { ok: true }
      return await guardar(r.outputPath, 'video')
    } finally {
      paradaPeloZenith = false
    }
  } catch (e) {
    return { ok: false, erro: msg(e) }
  }
}

export async function salvarReplay(): Promise<Resultado> {
  try {
    await garantirConexao()
    if (!replayAtivo) {
      await obs!.call('StartReplayBuffer')
      replayAtivo = true
      emitirMudou()
      return { ok: false, erro: `O replay começou agora; os próximos ${replaySegundosAjuste()} s ficam salvos. Aperte de novo depois.` }
    }
    const esperado = new Promise<string>((res) => { resolverReplay = res })
    await obs!.call('SaveReplayBuffer')
    let caminho: string | undefined = await Promise.race([esperado, dormir(4000).then(() => undefined)])
    resolverReplay = null
    if (!caminho) caminho = (await obs!.call('GetLastReplayBufferReplay')).savedReplayPath ?? ultimoReplay ?? undefined
    if (!caminho) return { ok: false, erro: 'O OBS não informou onde salvou o replay.' }
    return await guardar(caminho, 'replay')
  } catch (e) {
    resolverReplay = null
    return { ok: false, erro: msg(e) }
  }
}

export async function print(): Promise<Resultado> {
  try {
    await garantirConexao()
    const j = jogoAtual()
    const cena = (await obs!.call('GetCurrentProgramScene')).currentProgramSceneName
    const arquivo = join(pastaDoJogo(j.nome), nomeArquivo(j.nome, 'print', new Date(), '.png'))
    await mkdir(dirname(arquivo), { recursive: true })
    await obs!.call('SaveSourceScreenshot', { sourceName: cena, imageFormat: 'png', imageFilePath: arquivo })
    const st = await stat(arquivo).catch(() => null)
    avisarTodos('obs:salvou', { arquivo, nome: basename(arquivo), tipo: 'print', criadaEm: st?.mtimeMs ?? Date.now(), bytes: st?.size ?? 0, jogoId: j.id } satisfies Gravacao & { jogoId?: string })
    return { ok: true, arquivo }
  } catch (e) {
    return { ok: false, erro: msg(e) }
  }
}

/** Atalho global: começa ou para a gravação. Nunca lança. */
export async function alternarGravacao(): Promise<Resultado> {
  try {
    await garantirConexao()
    return gravando ? await parar() : await gravar()
  } catch (e) {
    return { ok: false, erro: msg(e) }
  }
}

/** Para os testes. */
export const __testes = {
  zerar(): void {
    obs = null
    marcarDesconectado()
    conectando = null
    ultimoErro = undefined
  },
  injetar(cli: unknown, estado: { replay?: boolean; gravando?: boolean } = {}): void {
    obs = cli as OBSWebSocket
    conectado = true
    replayAtivo = !!estado.replay
    gravando = !!estado.gravando
  }
}
