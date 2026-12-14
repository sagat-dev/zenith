// Gravador próprio do Zenith: um ffmpeg que captura a tela (ddagrab) + o som do PC e grava segmentos de 2 s
// (buffer contínuo). "Replay" = concatenar os últimos N s; "Gravar" = concatenar da marca até o fim.
import { spawn, type ChildProcess } from 'child_process'
import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'fs'
import { rename, rm, stat, writeFile } from 'fs/promises'
import { tmpdir } from 'os'
import type { Writable } from 'stream'
import { basename, join } from 'path'
import { app, desktopCapturer, screen } from 'electron'
import type { EstadoObs, Gravacao } from '../../compartilhado/tipos'
import { ajuste } from '../banco'
import { avisarTodos } from '../ipc'
import { aoSessoesMudarem, sessoesAtivas } from '../vigia'
import { dormir, jogoAtual, moverArquivo, nomeArquivo, pastaDoJogo, pastaGravacoes } from './arquivos'
import { registrar } from '../log'
import { acharFfmpeg, baixarFfmpeg, construirArgs, encodersDisponiveis, type Encoder } from './ffmpeg'
import { apagarSegmentos, concatenar, lerListaDoDisco, marcaDeLimpeza, pastasOrfas, segmentosDaGravacao, segmentosDoReplay, segmentosParaApagar, type Seg } from './segmentos'
import { monitorDaJanelaDaFrente } from '../primeiroPlano'
import { CapturadorSom, type CarregarCaptura } from './som'

type Resultado = { ok: boolean; erro?: string; arquivo?: string }

export const pastaCaptura = (): string => join(tmpdir(), 'zenith_captura')

// ---------- ajustes ----------
export const replaySegundos = (): number => Math.min(300, Math.max(5, Number(ajuste('gravacao:replay_s')) || 30))
export const replayAuto = (): boolean => ajuste('gravacao:replay_auto') !== '0'
/** Quadros por segundo da captura (padrão 60; medido: ~0,4 núcleo a 60 e ~0,3 a 30, ver CLAUDE.md). */
export const fpsCaptura = (): number => (ajuste('gravacao:fps') === '30' ? 30 : 60)

/** Replay manual (Alt+F10 sem jogo) liga a captura, mas não para sempre: expira se nenhum jogo abrir. */
const REPLAY_MANUAL_MS = 10 * 60_000
/** Depois de uma falha, tenta religar sozinho enquanto a captura for necessária. */
const RETENTAR_MS = 31_000
const MAX_RELIGACOES = 3

// ---------- estado ----------
let carregarPagina: CarregarCaptura | null = null
let proc: ChildProcess | null = null
let pastaAtual: string | null = null
let som: CapturadorSom | null = null
let iniciando: Promise<Resultado> | null = null
let gravando = false
/** a gravação está sendo montada (parar() em andamento): a captura e os segmentos não podem ser mexidos */
let salvando = false
let acaoEmCurso = false
let gravandoDesde: number | undefined
let marcado = 0
/** pastas de capturas anteriores da MESMA gravação (o ffmpeg caiu e foi religado numa pasta nova) */
let trechos: { pasta: string; marcado: number }[] = []
let religacoes = 0
let falhasSom = 0
let replayManual = false
let aviso: string | undefined
let erro: string | undefined
let falhouEm = 0
let baixando: number | undefined
let relogio: ReturnType<typeof setInterval> | null = null
let silencio: ReturnType<typeof setInterval> | null = null
let relogioReavaliar: ReturnType<typeof setTimeout> | null = null
let relogioReplayManual: ReturnType<typeof setTimeout> | null = null
let ultimoSom = 0
/** só nos testes: captura esta janela (por título) em vez de um monitor */
let janelaDeTeste: string | undefined

export function estadoZenith(): EstadoObs {
  const ff = !!acharFfmpeg()
  return {
    instalado: ff, aberto: !!proc, websocketLigado: false, conectado: !!proc, gravando, gravandoDesde,
    replayAtivo: !!proc, doZenith: false, pastaGravacoes: pastaGravacoes(), erro,
    motor: 'zenith', ffmpeg: ff, replaySegundos: replaySegundos(), replayLigado: !!proc, replayAuto: replayAuto(), aviso, baixando
  }
}

export const gravandoAgora = (): boolean => gravando || salvando

export function emitirMudou(): void {
  if (ajuste('gravacao:motor') === 'obs') return
  const e = estadoZenith()
  avisarTodos('obs:mudou', e)
  void import('../overlay').then((o) => o.indicadorGravacao(e.gravando, e.gravandoDesde)).catch(() => undefined)
}

// ---------- captura ----------
function precisaDeCaptura(): boolean {
  if (ajuste('gravacao:motor') === 'obs') return false
  return gravando || salvando || replayManual || (replayAuto() && sessoesAtivas().length > 0)
}

/**
 * Monitor a capturar: o da janela em primeiro plano (o jogo); sem ela (ou se for o próprio Zenith), o do cursor.
 * gfxcapture recebe o HMONITOR exato (sem depender de índice). O `indice` (posição em screen.getAllDisplays, que o
 * Electron monta com EnumDisplayMonitors) só serve de reserva: para o gfxcapture sem HMONITOR vale a mesma ordem, mas
 * o `output_idx` do ddagrab é a ordem DXGI por placa de vídeo, que NÃO dá para garantir igual (por isso gfxcapture vai primeiro).
 */
function alvoMonitor(): { indice: number; hmonitor?: string } {
  const f = monitorDaJanelaDaFrente()
  const d = f ? screen.getDisplayNearestPoint(screen.screenToDipPoint({ x: f.x, y: f.y })) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
  return { indice: Math.max(0, screen.getAllDisplays().findIndex((x) => x.id === d.id)), hmonitor: f?.hmonitor }
}

/** Escreve no pipe de áudio do ffmpeg; se ele não consome (pipe cheio), descarta em vez de acumular memória. */
function gravarNoPipe(b: Buffer): void {
  const s = proc?.stdio[3] as (Writable & { destroyed?: boolean }) | undefined
  if (s && !s.destroyed && s.writableLength < 4 * 1024 * 1024) s.write(b)
}

function escreverSom(b: Buffer): void {
  ultimoSom = Date.now()
  gravarNoPipe(b)
}

/** Tenta cada captura × encoder; o primeiro que fica de pé por 2,5 s vale. */
async function subirFfmpeg(ffmpeg: string, pasta: string, comAudio: boolean): Promise<{ p: ChildProcess; encoder: Encoder } | { falha: string }> {
  let ultima = 'nenhum encoder funcionou'
  const alvo = alvoMonitor()
  // com janela de teste, SÓ gfxcapture da janela: ddagrab capturaria um monitor de verdade
  for (const captura of (janelaDeTeste ? ['gfxcapture'] : ['gfxcapture', 'ddagrab']) as ('gfxcapture' | 'ddagrab')[]) {
    for (const encoder of await encodersDisponiveis(ffmpeg)) {
      const args = construirArgs({
        encoder, captura, monitor: alvo.indice, hmonitor: alvo.hmonitor, janela: janelaDeTeste,
        fps: encoder === 'libx264' ? Math.min(30, fpsCaptura()) : fpsCaptura(), pastaSegmentos: pasta, comAudio
      })
      const p = spawn(ffmpeg, args, { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe', ...(comAudio ? (['pipe'] as const) : [])] })
      let log = ''
      p.stderr?.on('data', (d) => (log = (log + d).slice(-1500)))
      p.stdin?.on('error', () => undefined)
      ;(p.stdio[3] as NodeJS.WritableStream | undefined)?.on('error', () => undefined)
      const caiu = await new Promise<boolean>((res) => {
        p.once('exit', () => res(true))
        p.once('error', () => res(true))
        setTimeout(() => res(false), 2500)
      })
      if (!caiu) {
        registrar(`gravador: captura ligada (${captura} + ${encoder}${comAudio ? ' + som' : ''})`)
        p.on('exit', (c) => { registrar(`gravador: ffmpeg saiu (${c})`, log.trim().split(/\r?\n/).slice(-4).join(' | ')); aoCair(p, log) })
        return { p, encoder }
      }
      ultima = `${encoder}: ${log.trim().split(/\r?\n/).pop() ?? 'saiu sem mensagem'}`
      registrar(`gravador: ${captura} + ${encoder} falhou`, log.trim().split(/\r?\n/).slice(-4).join(' | '))
    }
  }
  return { falha: ultima }
}

function aoCair(p: ChildProcess, log: string): void {
  if (proc !== p) return
  proc = null
  som?.parar()
  som = null
  limparRelogios()
  falhouEm = Date.now()
  const motivo = log.trim().split(/\r?\n/).pop() ?? 'o ffmpeg fechou'
  if (salvando) {
    // parar() está montando: ele lê a pasta do disco, nada a fazer aqui
  } else if (gravando) {
    // guarda o que já foi gravado e religa a captura numa pasta NOVA; no fim as pastas são juntadas
    if (pastaAtual) trechos.push({ pasta: pastaAtual, marcado })
    pastaAtual = null
    marcado = 0
    if (religacoes < MAX_RELIGACOES) {
      religacoes++
      erro = 'A captura parou e foi religada; houve um pedaço sem gravar.'
      registrar(`gravador: religando a captura (${religacoes}/${MAX_RELIGACOES})`, motivo)
      falhouEm = 0
      void garantirCaptura().then((r) => { if (!r.ok) { erro = `A captura parou e não voltou: ${r.erro}. O que já foi gravado dá para salvar parando a gravação.`; emitirMudou() } })
    } else {
      erro = 'A captura parou no meio. O que já foi gravado dá para salvar parando a gravação.'
    }
  } else {
    erro = `A captura parou: ${motivo}`
    void removerPasta()
    agendarReavaliar()
  }
  emitirMudou()
}

function limparRelogios(): void {
  if (relogio) clearInterval(relogio)
  if (silencio) clearInterval(silencio)
  relogio = silencio = null
}

/** Enquanto a captura for necessária e não estiver de pé, tenta de novo (a cada ~30 s). */
function agendarReavaliar(): void {
  if (relogioReavaliar) return
  relogioReavaliar = setTimeout(() => { relogioReavaliar = null; void reavaliar() }, RETENTAR_MS)
  relogioReavaliar.unref()
}

/** Apaga pastas de captura que sobraram de execuções antigas (nunca as em uso nem as `falhou_*` recentes). */
export function limparOrfas(): void {
  try {
    const base = pastaCaptura()
    if (!existsSync(base)) return
    const emUso = [pastaAtual, ...trechos.map((t) => t.pasta)].filter((x): x is string => !!x).map((x) => basename(x))
    const entradas = readdirSync(base).map((nome) => ({ nome, mtimeMs: statSync(join(base, nome)).mtimeMs }))
    for (const nome of pastasOrfas(entradas, Date.now(), emUso)) {
      try { rmSync(join(base, nome), { recursive: true, force: true }) } catch { /* em uso */ }
    }
  } catch { /* sem pasta */ }
}

export function garantirCaptura(): Promise<Resultado> {
  if (proc) return Promise.resolve({ ok: true })
  if (iniciando) return iniciando
  const p = (async (): Promise<Resultado> => {
    const ffmpeg = acharFfmpeg()
    if (!ffmpeg) return { ok: false, erro: 'Falta o gravador. Baixe em Contas e ajustes > Gravação.' }
    limparOrfas()
    const pasta = join(pastaCaptura(), String(Date.now()))
    mkdirSync(pasta, { recursive: true })
    erro = undefined
    aviso = undefined
    falhasSom = 0
    let comAudio = false
    if (carregarPagina) {
      const s = new CapturadorSom(escreverSom, carregarPagina)
      som = s
      s.aoFalhar = (msg) => reiniciarSom(s, msg)
      comAudio = await s.iniciar()
      if (!comAudio) {
        aviso = `Gravando sem o som do PC (${s.ultimoErro ?? 'sem resposta'}).`
        s.parar()
        som = null
      } else if (s.mudo) {
        registrar('gravador: som do PC ligado, mas sem áudio tocando ainda (o silêncio preenche)')
      }
    } else aviso = 'Gravando sem o som do PC.'
    const r = await subirFfmpeg(ffmpeg, pasta, comAudio)
    if ('falha' in r) {
      som?.parar()
      som = null
      rmSync(pasta, { recursive: true, force: true })
      erro = `Não consegui iniciar a captura (${r.falha}).`
      falhouEm = Date.now()
      agendarReavaliar()
      emitirMudou()
      return { ok: false, erro }
    }
    proc = r.p
    pastaAtual = pasta
    ultimoSom = Date.now()
    if (comAudio) {
      // se o som silenciar (loopback não manda nada sem áudio tocando), completa com zeros para o ffmpeg não travar
      silencio = setInterval(() => {
        if (Date.now() - ultimoSom > 250) gravarNoPipe(Buffer.alloc(4800 * 2 * 4))
      }, 100)
    }
    relogio = setInterval(() => void limparAntigos(), 3000)
    emitirMudou()
    return { ok: true }
  })().finally(() => { iniciando = null })
  iniciando = p
  // garantirCaptura demora (som + testes de encoder): se o jogo fechou nesse meio tempo, não deixa o ffmpeg rodando sem motivo
  void p.then(() => { if (proc && !precisaDeCaptura()) void reavaliar() })
  return p
}

/** O som do PC falhou depois de iniciar: registra e tenta de novo (o silêncio mantém o ffmpeg vivo enquanto isso). */
function reiniciarSom(s: CapturadorSom, msg: string): void {
  registrar('gravador: erro na captura do som', msg)
  if (som !== s || ++falhasSom > 3) return
  setTimeout(() => {
    if (som !== s || !proc) return
    void s.iniciar().then((ok) => registrar(ok ? 'gravador: som do PC religado' : 'gravador: o som do PC não voltou', s.ultimoErro ?? ''))
  }, 2000).unref()
}

async function limparAntigos(): Promise<void> {
  if (!pastaAtual) return
  // durante a gravação E enquanto ela é montada (parar() espera o último segmento fechar) nada da gravação pode sumir
  await apagarSegmentos(segmentosParaApagar(lerListaDoDisco(pastaAtual), replaySegundos(), marcaDeLimpeza(gravando, salvando, marcado)))
}

/** Encerra o ffmpeg com 'q' (fecha o último segmento) e espera. */
async function pararCaptura(): Promise<void> {
  const p = proc
  proc = null
  limparRelogios()
  som?.parar()
  som = null
  if (p) {
    await new Promise<void>((res) => {
      // com o pipe de áudio aberto o ffmpeg ignora o 'q': depois de 1,5 s mata (os segmentos fechados já bastam)
      const t = setTimeout(() => { p.kill(); res() }, 1500)
      p.once('exit', () => { clearTimeout(t); res() })
      try { p.stdin?.write('q'); (p.stdio[3] as NodeJS.WritableStream | undefined)?.end() } catch { p.kill() }
    })
  }
}

async function removerPasta(): Promise<void> {
  const pasta = pastaAtual
  pastaAtual = null
  if (pasta) await rm(pasta, { recursive: true, force: true }).catch(() => undefined)
}

/** Liga/desliga a captura conforme gravação, replay manual e jogo aberto. */
export async function reavaliar(): Promise<void> {
  const quer = precisaDeCaptura()
  if (quer && !proc && !iniciando && Date.now() - falhouEm > 30_000) await garantirCaptura()
  else if (!quer && proc) {
    await pararCaptura()
    await removerPasta()
  }
  if (quer && !proc) agendarReavaliar()
  emitirMudou()
}

export function iniciarGravador(carregar: CarregarCaptura): void {
  carregarPagina = carregar
  limparOrfas() // sobras de uma execução anterior (sem captura ativa agora)
  aoSessoesMudarem((s) => {
    if (!s.length) { replayManual = false; if (relogioReplayManual) { clearTimeout(relogioReplayManual); relogioReplayManual = null } }
    void reavaliar()
  })
  // Fechando o Zenith com uma gravação em andamento: tenta montar o que já tem antes de apagar a pasta.
  app.on('before-quit', (e) => {
    if (!gravando || saindoComSalvamento) return
    saindoComSalvamento = true
    e.preventDefault()
    const limite = new Promise<void>((r) => setTimeout(r, 20_000))
    void Promise.race([parar().then(() => undefined), limite]).finally(() => { pararGravador(); app.quit() })
  })
  void reavaliar()
}
let saindoComSalvamento = false
app.on('will-quit', () => { saindoComSalvamento = true; pararGravador() })

export function pararGravador(): void {
  // gravação em andamento: o before-quit de iniciarGravador salva primeiro (e chama de novo depois)
  if (gravando && !saindoComSalvamento) return
  limparRelogios()
  if (relogioReavaliar) { clearTimeout(relogioReavaliar); relogioReavaliar = null }
  if (relogioReplayManual) { clearTimeout(relogioReplayManual); relogioReplayManual = null }
  som?.parar()
  som = null
  const p = proc
  proc = null
  gravando = false
  try { p?.stdin?.write('q'); (p?.stdio[3] as NodeJS.WritableStream | undefined)?.end() } catch { /* já fechou */ }
  setTimeout(() => p?.kill(), 800).unref()
  try { if (pastaAtual) rmSync(pastaAtual, { recursive: true, force: true }) } catch { /* ok */ }
}

// ---------- guardar ----------
async function guardar(origem: string, tipo: Gravacao['tipo']): Promise<Resultado> {
  try {
    const j = jogoAtual()
    const ext = origem.match(/\.[^.]+$/)?.[0] ?? (tipo === 'print' ? '.png' : '.mp4')
    let dest = join(pastaDoJogo(j.nome), nomeArquivo(j.nome, tipo, new Date(), ext))
    if (existsSync(dest)) dest = dest.replace(/(\.[^.]+)$/, ' (2)$1')
    if (origem !== dest) await moverArquivo(origem, dest)
    const st = await stat(dest)
    avisarTodos('obs:salvou', { arquivo: dest, nome: basename(dest), tipo, criadaEm: st.mtimeMs, bytes: st.size, jogoId: j.id } satisfies Gravacao & { jogoId?: string })
    emitirMudou()
    return { ok: true, arquivo: dest }
  } catch (e) {
    registrar('gravador: não guardou', (e as Error).message)
    return { ok: false, erro: `Não consegui guardar o arquivo: ${(e as Error).message}` }
  }
}

async function montar(segs: Seg[], tipo: Gravacao['tipo']): Promise<Resultado> {
  const ffmpeg = acharFfmpeg()
  if (!ffmpeg) return { ok: false, erro: 'Falta o gravador (ffmpeg).' }
  mkdirSync(pastaCaptura(), { recursive: true })
  const tmp = join(pastaCaptura(), `saida_${Date.now()}.mp4`)
  const r = await concatenar(ffmpeg, segs, tmp)
  if (!r.ok) return r
  return guardar(tmp, tipo)
}

const proximoIndice = (l: { idx: number }[]): number => (l.length ? l[l.length - 1].idx + 1 : 0)

/** Uma ação por vez (Alt+F9 duplo, tecla repetindo, clique + atalho): a segunda é recusada em vez de embaralhar o estado. */
async function exclusivo(f: () => Promise<Resultado>): Promise<Resultado> {
  if (acaoEmCurso) return { ok: false, erro: 'Aguarde: a ação anterior ainda está terminando.' }
  acaoEmCurso = true
  try { return await f() } finally { acaoEmCurso = false }
}

// ---------- ações ----------
export function salvarReplay(): Promise<Resultado> {
  return exclusivo(async () => {
    try {
      const n = replaySegundos()
      if (!proc || !pastaAtual) {
        replayManual = true
        if (relogioReplayManual) clearTimeout(relogioReplayManual)
        relogioReplayManual = setTimeout(() => { relogioReplayManual = null; replayManual = false; void reavaliar() }, REPLAY_MANUAL_MS)
        relogioReplayManual.unref()
        const r = await garantirCaptura()
        if (!r.ok) { replayManual = false; return r }
        return { ok: false, erro: `O replay começou agora; os próximos ${n} s ficam guardados.` }
      }
      const segs = segmentosDoReplay(lerListaDoDisco(pastaAtual), n)
      if (!segs.length) return { ok: false, erro: 'O replay ainda está enchendo. Tente de novo em instantes.' }
      return await montar(segs, 'replay')
    } catch (e) {
      registrar('gravador: erro', (e as Error).message)
      return { ok: false, erro: (e as Error).message }
    }
  })
}

async function gravarInterno(): Promise<Resultado> {
  try {
    if (gravando || salvando) return { ok: true }
    // gravando=true ANTES de subir a captura: sem isso, o fim do garantirCaptura achava que ninguém a queria e a desligava
    gravando = true
    gravandoDesde = undefined
    marcado = 0 // até a marca real sair, nada da pasta pode ser apagado
    trechos = []
    religacoes = 0
    const r = await garantirCaptura()
    if (!r.ok) { gravando = false; emitirMudou(); return r }
    marcado = proximoIndice(lerListaDoDisco(pastaAtual!))
    gravandoDesde = Date.now()
    emitirMudou()
    return { ok: true }
  } catch (e) {
    gravando = false
    registrar('gravador: erro', (e as Error).message)
    return { ok: false, erro: (e as Error).message }
  }
}

async function pararInterno(): Promise<Resultado> {
  if (!gravando) return { ok: true }
  // `salvando` desde o primeiro instante: a limpeza de 3 s e o reavaliar() respeitam até a montagem acabar
  salvando = true
  gravando = false
  gravandoDesde = undefined
  try {
    const viva = pastaAtual
    if (proc && viva) {
      // espera o segmento aberto fechar (até ~2 s) para não perder o fim
      const antes = proximoIndice(lerListaDoDisco(viva))
      for (let i = 0; i < 30 && proc && proximoIndice(lerListaDoDisco(viva)) <= antes; i++) await dormir(200)
    }
    // Se o ffmpeg morreu no meio, o que já está no disco ainda vale: monta das pastas antigas + a atual.
    const partes = [...trechos, ...(viva ? [{ pasta: viva, marcado }] : [])]
    if (!partes.length) { emitirMudou(); return { ok: false, erro: erro ?? 'A captura já tinha parado e não sobrou nada gravado.' } }
    const segs = partes.flatMap((t) => segmentosDaGravacao(lerListaDoDisco(t.pasta), t.marcado))
    const r = segs.length ? await montar(segs, 'video') : { ok: false, erro: 'Não sobrou nada gravado.' }
    if (r.ok) {
      for (const t of trechos) await rm(t.pasta, { recursive: true, force: true }).catch(() => undefined)
      trechos = []
      salvando = false
      if (!precisaDeCaptura()) { await pararCaptura(); await removerPasta() }
    } else {
      // não deu para montar: NADA é apagado; as pastas ficam (falhou_*) e o aviso diz onde
      salvando = false
      await pararCaptura()
      const guardadas: string[] = []
      for (const t of partes) {
        const novo = join(pastaCaptura(), `falhou_${basename(t.pasta)}`)
        try { await rename(t.pasta, novo); guardadas.push(novo) } catch { guardadas.push(t.pasta) }
      }
      pastaAtual = null
      trechos = []
      r.erro = `${r.erro ?? 'Não consegui montar a gravação.'} Os pedaços ficaram em ${guardadas[0] ?? pastaCaptura()}.`
      registrar('gravador: gravação não montada, pedaços mantidos', guardadas.join(' ; '))
    }
    return r
  } catch (e) {
    registrar('gravador: erro', (e as Error).message)
    return { ok: false, erro: (e as Error).message }
  } finally {
    salvando = false
    emitirMudou()
    void reavaliar()
  }
}

export function gravar(): Promise<Resultado> { return exclusivo(gravarInterno) }
export function parar(): Promise<Resultado> { return exclusivo(pararInterno) }
export function alternarGravacao(): Promise<Resultado> { return exclusivo(() => (gravando ? pararInterno() : gravarInterno())) }

export async function print(): Promise<Resultado> {
  try {
    const f = monitorDaJanelaDaFrente()
    const d = f ? screen.getDisplayNearestPoint(screen.screenToDipPoint({ x: f.x, y: f.y })) : screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
    const esc = d.scaleFactor || 1
    const fontes = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: Math.round(d.size.width * esc), height: Math.round(d.size.height * esc) } })
    const fonte = fontes.find((s) => s.display_id === String(d.id)) ?? fontes[0]
    if (!fonte || fonte.thumbnail.isEmpty()) return { ok: false, erro: 'Não consegui capturar a tela.' }
    const tmp = join(tmpdir(), `zenith_print_${Date.now()}.png`)
    await writeFile(tmp, fonte.thumbnail.toPNG())
    return await guardar(tmp, 'print')
  } catch (e) {
    registrar('gravador: erro', (e as Error).message)
    return { ok: false, erro: (e as Error).message }
  }
}

// ---------- download do gravador ----------
export async function baixarGravador(): Promise<{ ok: boolean; erro?: string }> {
  if (baixando !== undefined) return { ok: false, erro: 'Já está baixando.' }
  baixando = 0
  emitirMudou()
  let ultimo = 0
  let r: { ok: boolean; erro?: string }
  try {
    r = await baixarFfmpeg((p) => {
      baixando = p
      if (Date.now() - ultimo > 300 || p >= 1) { ultimo = Date.now(); emitirMudou() }
    })
  } catch (e) {
    r = { ok: false, erro: `Não consegui baixar o gravador: ${(e as Error).message}` }
  } finally {
    baixando = undefined // nunca fica preso em "baixando" (senão um novo download seria recusado para sempre)
  }
  if (!r.ok) erro = r.erro
  else { erro = undefined; falhouEm = 0 }
  emitirMudou()
  if (r.ok) void reavaliar()
  return r
}

export const __testes = {
  zerar(): void { gravando = false; salvando = false; acaoEmCurso = false; replayManual = false; proc = null; pastaAtual = null; trechos = [] },
  /** captura uma janela (por título) em vez do monitor: só para testes com janela própria fora da tela */
  capturarJanela(titulo: string | undefined): void { janelaDeTeste = titulo }
}
