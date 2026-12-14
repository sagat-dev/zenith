// Helper Steamworks: roda como processo filho (electron.exe com ELECTRON_RUN_AS_NODE=1). Não importa Electron.
// Uso: helper.js --dll <steam_api64.dll> --appid <n> --nomes <base64 JSON> [--ler]
// Saída: uma linha JSON {ok, jaTinha, marcadas, naoExistem, erro?}
import { mkdtempSync, writeFileSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import koffi from 'koffi'

type Res = { ok: boolean; jaTinha: string[]; marcadas: string[]; naoExistem: string[]; erro?: string }

function arg(nome: string): string | undefined {
  const i = process.argv.indexOf(nome)
  return i >= 0 ? process.argv[i + 1] : undefined
}

function saida(r: Res): never {
  process.stdout.write(JSON.stringify(r) + '\n', () => process.exit(r.ok ? 0 : 1))
  // garante saída mesmo se o flush travar
  setTimeout(() => process.exit(r.ok ? 0 : 1), 2000)
  return undefined as never
}

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function principal(): Promise<Res> {
  const res: Res = { ok: false, jaTinha: [], marcadas: [], naoExistem: [] }
  const dll = arg('--dll')
  const appId = Number(arg('--appid'))
  const b64 = arg('--nomes')
  const soLer = process.argv.includes('--ler')
  if (!dll || !appId || !b64) return { ...res, erro: 'Argumentos inválidos do helper.' }
  const nomes: string[] = JSON.parse(Buffer.from(b64, 'base64').toString('utf8')).map(String)

  // Pasta de trabalho temporária com steam_appid.txt (a Steam identifica o "jogo" por ela / pelo env).
  const pasta = mkdtempSync(join(tmpdir(), 'zenith-sw-'))
  writeFileSync(join(pasta, 'steam_appid.txt'), String(appId))
  process.env.SteamAppId = String(appId)
  process.env.SteamGameId = String(appId)
  process.chdir(pasta)

  let lib: ReturnType<typeof koffi.load> | null = null
  let iniciou = false
  let shutdown: (() => void) | null = null
  try {
    try {
      lib = koffi.load(dll)
    } catch (e) {
      return { ...res, erro: 'Não consegui carregar o steam_api64.dll: ' + (e as Error).message }
    }
    const tem = (n: string): boolean => {
      try {
        lib!.func(`void* ${n}()`)
        return true
      } catch {
        return false
      }
    }

    // Init: SteamAPI_InitFlat(char errMsg[1024]) nas versões novas; SteamAPI_Init() nas antigas.
    if (tem('SteamAPI_InitFlat')) {
      const initFlat = lib.func('int SteamAPI_InitFlat(_Out_ uint8_t *errMsg)')
      const buf = Buffer.alloc(1024)
      const r = initFlat(buf)
      if (r !== 0) {
        const msg = buf.toString('utf8').split('\0')[0]
        return { ...res, erro: `Falha ao iniciar a Steamworks (código ${r}): ${msg || 'a Steam está aberta e logada?'}` }
      }
    } else {
      const init = lib.func('bool SteamAPI_Init()')
      if (!init()) return { ...res, erro: 'Falha ao iniciar a Steamworks. A Steam está aberta e logada?' }
    }
    iniciou = true
    const sd = lib.func('void SteamAPI_Shutdown()')
    shutdown = () => sd()
    // Despacho manual de callbacks (ManualDispatch) para conseguir ler UserStatsStored_t (id 1102) sem classes C++.
    let confirmou: boolean | null = null // null = ainda sem resposta
    let bombear: () => void
    if (tem('SteamAPI_ManualDispatch_Init')) {
      lib.func('void SteamAPI_ManualDispatch_Init()')()
      const msgT = koffi.struct('CallbackMsg_t', { user: 'int32_t', cb: 'int32_t', param: 'void*', cub: 'int32_t' })
      const pipe = lib.func('int SteamAPI_GetHSteamPipe()')
      const runFrame = lib.func('void SteamAPI_ManualDispatch_RunFrame(int pipe)')
      const prox = lib.func('bool SteamAPI_ManualDispatch_GetNextCallback(int pipe, _Out_ CallbackMsg_t *msg)')
      const livrar = lib.func('void SteamAPI_ManualDispatch_FreeLastCallback(int pipe)')
      bombear = () => {
        const h = pipe()
        runFrame(h)
        for (let k = 0; k < 64; k++) {
          const m: { cb: number; param: unknown } = { cb: 0, param: null }
          if (!prox(h, m)) break
          if (m.cb === 1102 && m.param) {
            const eresult = koffi.decode(m.param, 8, 'int32_t') as number
            confirmou = eresult === 1 // k_EResultOK
          }
          livrar(h)
        }
      }
    } else {
      const rc = lib.func('void SteamAPI_RunCallbacks()')
      bombear = () => rc()
    }
    const runCallbacks = (): void => bombear()

    // Interfaces versionadas: tenta da mais nova para a mais antiga.
    const achar = (prefixo: string, versoes: string[]): (() => unknown) | null => {
      for (const v of versoes) {
        try {
          return lib!.func(`void* ${prefixo}${v}()`) as () => unknown
        } catch {
          /* próxima */
        }
      }
      return null
    }
    const getStats = achar('SteamAPI_SteamUserStats_v', ['014', '013', '012', '011', '010', '009', '008'])
    const getApps = achar('SteamAPI_SteamApps_v', ['010', '009', '008'])
    if (!getStats) return { ...res, erro: 'Esta versão do steam_api64.dll não tem ISteamUserStats.' }
    const stats = getStats()
    const apps = getApps ? getApps() : null

    if (apps) {
      const subscribed = lib.func('bool SteamAPI_ISteamApps_BIsSubscribedApp(void* self, uint32_t appId)')
      if (!subscribed(apps, appId)) return { ...res, erro: 'Esta conta Steam não tem este jogo (BIsSubscribedApp = falso).' }
    }

    const getAch = lib.func('bool SteamAPI_ISteamUserStats_GetAchievement(void* self, str name, _Out_ bool *achieved)')
    const setAch = lib.func('bool SteamAPI_ISteamUserStats_SetAchievement(void* self, str name)')
    const store = lib.func('bool SteamAPI_ISteamUserStats_StoreStats(void* self)')
    // No SDK novo as stats do usuário já vêm carregadas; RequestCurrentStats é depreciada. Chama mesmo assim (inofensivo) por compatibilidade.
    try {
      const req = lib.func('bool SteamAPI_ISteamUserStats_RequestCurrentStats(void* self)')
      req(stats)
    } catch {
      /* ausente: ok */
    }
    for (let i = 0; i < 10; i++) {
      runCallbacks()
      await dormir(100)
    }

    const faltam: string[] = []
    for (const n of nomes) {
      const out = [false]
      const existe = getAch(stats, n, out)
      if (!existe) res.naoExistem.push(n)
      else if (out[0]) res.jaTinha.push(n)
      else faltam.push(n)
    }
    if (soLer) {
      // No modo leitura, "marcadas" fica vazio e as pendentes ficam de fora (quem chamou deduz: nomes - jaTinha - naoExistem).
      res.ok = true
      return res
    }

    for (const n of faltam) {
      if (setAch(stats, n)) res.marcadas.push(n)
      else res.naoExistem.push(n)
    }
    if (res.marcadas.length) {
      if (!store(stats)) return { ...res, marcadas: [], erro: 'StoreStats recusou o envio (tente de novo em alguns minutos).' }
      // Aguarda UserStatsStored_t (id 1102) via ManualDispatch; eResult 1 = OK.
      const fim = Date.now() + 15000
      while (Date.now() < fim && confirmou === null) {
        runCallbacks()
        await dormir(200)
      }
      if (confirmou === false) return { ...res, marcadas: [], erro: 'A Steam recusou o envio (UserStatsStored com erro).' }
      if (confirmou === null) return { ...res, erro: 'Não recebi a confirmação da Steam (o envio pode ter saído; confira a lista).' }
    }
    res.ok = true
    return res
  } catch (e) {
    return { ...res, erro: (e as Error).message }
  } finally {
    try {
      if (iniciou && shutdown) shutdown()
    } catch {
      /* ignora */
    }
    try {
      rmSync(pasta, { recursive: true, force: true })
    } catch {
      /* ignora */
    }
  }
}

principal().then(saida, (e) => saida({ ok: false, jaTinha: [], marcadas: [], naoExistem: [], erro: String(e?.message ?? e) }))
