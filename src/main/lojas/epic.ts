// Detector da Epic Games Store: lê os manifestos .item do launcher. Só leitura.
import { readdir } from 'fs/promises'
import { join } from 'path'
import { homedir } from 'os'
import type { Detector, JogoDetectado } from './tipos'
import { idJogo } from './tipos'
import { existe, lerRegistro, lerTexto, ErroFonte } from './util'

const DIR_MANIFESTOS = 'C:\\ProgramData\\Epic\\EpicGamesLauncher\\Data\\Manifests'
const ARQ_INSTALADOS = 'C:\\ProgramData\\Epic\\UnrealEngineLauncher\\LauncherInstalled.dat'

/** Link do launcher da Epic que desinstala (o próprio launcher pede a confirmação: silent=false). */
export function uriDesinstalarEpic(appName: string, namespace?: string, itemId?: string): string {
  const alvo = namespace && itemId ? `${namespace}%3A${itemId}%3A${appName}` : encodeURIComponent(appName)
  return `com.epicgames.launcher://apps/${alvo}?action=uninstall&silent=false`
}

/** Converte o JSON de um manifesto .item em JogoDetectado (null se não for um jogo válido/completo). */
export function itemEpicParaJogo(item: any): JogoDetectado | null {
  if (!item || typeof item !== 'object') return null
  const appName = String(item.AppName ?? '')
  const nome = String(item.DisplayName ?? '').trim()
  if (!appName || !nome) return null
  if (item.bIsIncompleteInstall) return null
  const cats: unknown = item.AppCategories
  if (Array.isArray(cats) && !cats.some((c) => String(c).toLowerCase() === 'games')) return null
  const pasta = item.InstallLocation ? String(item.InstallLocation) : undefined
  const jogo: JogoDetectado = {
    id: idJogo('epic', appName),
    loja: 'epic',
    idNaLoja: appName,
    nome,
    instalado: true
  }
  if (pasta) {
    jogo.pasta = pasta
    if (item.LaunchExecutable) jogo.exe = join(pasta, String(item.LaunchExecutable))
  }
  if (item.CatalogNamespace && item.CatalogItemId) {
    jogo.lancar = {
      tipo: 'uri',
      uri: `com.epicgames.launcher://apps/${item.CatalogNamespace}%3A${item.CatalogItemId}%3A${appName}?action=launch&silent=true`
    }
  }
  jogo.desinstalar = { tipo: 'uri', uri: uriDesinstalarEpic(appName, item.CatalogNamespace ? String(item.CatalogNamespace) : undefined, item.CatalogItemId ? String(item.CatalogItemId) : undefined) }
  const tam = Number(item.InstallSize)
  if (tam > 0) jogo.tamanho = tam
  return jogo
}

export const detectorEpic: Detector = {
  loja: 'epic',
  async detectar(): Promise<JogoDetectado[]> {
    try {
      const jogos = new Map<string, JogoDetectado>()
      if (await existe(DIR_MANIFESTOS)) {
        for (const arq of await readdir(DIR_MANIFESTOS)) {
          if (!arq.toLowerCase().endsWith('.item')) continue
          const txt = await lerTexto(join(DIR_MANIFESTOS, arq))
          if (!txt) continue
          try {
            const j = itemEpicParaJogo(JSON.parse(txt))
            if (j) jogos.set(j.id, j)
          } catch {
            /* manifesto corrompido */
          }
        }
      }
      // Fallback: LauncherInstalled.dat (só preenche o que os manifestos não trouxeram)
      const dat = await lerTexto(ARQ_INSTALADOS)
      if (dat) {
        try {
          const lista: any[] = JSON.parse(dat)?.InstallationList ?? []
          for (const e of lista) {
            const appName = String(e?.AppName ?? '')
            if (!appName || /^UE_/i.test(appName) || !e.InstallLocation || jogos.has(idJogo('epic', appName))) continue
            if (!(await existe(String(e.InstallLocation)))) continue
            // Itens da Unreal Engine/ferramentas não têm manifesto de jogo; usa o nome da pasta.
            const nome = String(e.InstallLocation).split(/[\\/]/).filter(Boolean).pop() ?? appName
            jogos.set(idJogo('epic', appName), {
              id: idJogo('epic', appName),
              loja: 'epic',
              idNaLoja: appName,
              nome,
              instalado: true,
              pasta: String(e.InstallLocation),
              ...(e.NamespaceId && e.ItemId
                ? { lancar: { tipo: 'uri' as const, uri: `com.epicgames.launcher://apps/${e.NamespaceId}%3A${e.ItemId}%3A${appName}?action=launch&silent=true` } }
                : {}),
              desinstalar: { tipo: 'uri' as const, uri: uriDesinstalarEpic(appName, e.NamespaceId ? String(e.NamespaceId) : undefined, e.ItemId ? String(e.ItemId) : undefined) }
            })
          }
        } catch {
          /* dat inválido */
        }
      }
      // Launcher novo (eglv2, dez/2026): instalações em %LOCALAPPDATA%\com.epicgames.eglv2\installations.jsonl.
      // Abrir pelo exe (PlayRDR2.exe) dá "Não foi possível executar o jogo": tem que ser pelo link da Epic.
      for (const j of await jogosEpicV2()) if (!jogos.has(j.id)) jogos.set(j.id, j)
      // Fallback 2: launcher instalado só no usuário (sem manifestos .item). Jogos da Epic aparecem
      // no registro de desinstalação e têm a pasta .egstore dentro da pasta do jogo.
      const pastasConhecidas = new Set([...jogos.values()].map((j) => j.pasta?.toLowerCase()))
      for (const j of await jogosEpicPeloRegistro()) {
        if (!pastasConhecidas.has(j.pasta?.toLowerCase())) jogos.set(j.id, j)
      }
      return [...jogos.values()]
    } catch (e) {
      if (e instanceof ErroFonte) throw e // fonte falhou: não é "nenhum jogo"
      return []
    }
  }
}

const CHAVES_DESINSTALAR = [
  'HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKLM\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall',
  'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall'
]

/** Escolhe o executável para abrir: DisplayIcon se for .exe da pasta; senão Play*.exe; senão o primeiro .exe da raiz. */
async function exeDaPasta(pasta: string, icone?: string): Promise<string | undefined> {
  const ic = icone?.replace(/^"|"$/g, '').replace(/,\d+$/, '')
  if (ic && /\.exe$/i.test(ic) && ic.toLowerCase().startsWith(pasta.toLowerCase()) && (await existe(ic))) return ic
  try {
    const exes = (await readdir(pasta)).filter((a) => /\.exe$/i.test(a) && !/unins|crash|report|setup|redist/i.test(a))
    const play = exes.find((a) => /^play/i.test(a))
    const escolhido = play ?? exes[0]
    return escolhido ? join(pasta, escolhido) : undefined
  } catch {
    return undefined
  }
}

export async function jogosEpicPeloRegistro(): Promise<JogoDetectado[]> {
  const achados: JogoDetectado[] = []
  const vistos = new Set<string>()
  for (const chave of CHAVES_DESINSTALAR) {
    const arvore = await lerRegistro(chave, true)
    for (const valores of arvore.values()) {
      const pasta = valores['installlocation']?.replace(/[\\/]+$/, '')
      const nome = valores['displayname']?.trim()
      if (!pasta || !nome || vistos.has(pasta.toLowerCase())) continue
      if (!(await existe(join(pasta, '.egstore')))) continue
      vistos.add(pasta.toLowerCase())
      const idLoja = 'pasta-' + (pasta.split(/[\\/]/).pop() ?? nome).toLowerCase()
      const exe = await exeDaPasta(pasta, valores['displayicon'])
      achados.push({
        id: idJogo('epic', idLoja),
        loja: 'epic',
        idNaLoja: idLoja,
        nome,
        instalado: true,
        pasta,
        exe,
        lancar: exe ? { tipo: 'exe', caminho: exe, pasta } : undefined
      })
    }
  }
  // O launcher às vezes perde a entrada de desinstalação (aconteceu com o RDR2 em 2026-12-13): varre também
  // as pastas padrão da Epic atrás de jogos com .egstore. O nome vem da pasta ("RedDeadRedemption2" → "Red Dead Redemption 2").
  for (const raiz of [join(homedir(), 'Epic Games'), 'C:\\Program Files\\Epic Games']) {
    let nomes: string[] = []
    try { nomes = await readdir(raiz) } catch { continue }
    for (const n of nomes) {
      const pasta = join(raiz, n)
      if (vistos.has(pasta.toLowerCase()) || !(await existe(join(pasta, '.egstore')))) continue
      vistos.add(pasta.toLowerCase())
      const idLoja = 'pasta-' + n.toLowerCase()
      const exe = await exeDaPasta(pasta)
      achados.push({
        id: idJogo('epic', idLoja), loja: 'epic', idNaLoja: idLoja, nome: nomeDaPasta(n), instalado: true, pasta, exe,
        lancar: exe ? { tipo: 'exe', caminho: exe, pasta } : undefined
      })
    }
  }
  return achados
}

const ARQ_V2 = join(process.env.LOCALAPPDATA ?? join(homedir(), 'AppData', 'Local'), 'com.epicgames.eglv2', 'installations.jsonl')

/** Lê o diário de instalações do launcher novo: cada linha substitui a anterior do mesmo installationId. */
export function lerInstalacoesV2(txt: string): { dir: string; appName: string; exe?: string }[] {
  const porId = new Map<string, Record<string, unknown> | null>()
  for (const linha of txt.split(/\r?\n/)) {
    if (!linha.trim()) continue
    let o: Record<string, unknown>
    try { o = JSON.parse(linha) } catch { continue }
    const id = typeof o.installationId === 'string' ? o.installationId : null
    if (!id) continue
    porId.set(id, o.deleted ? null : o)
  }
  const saida: { dir: string; appName: string; exe?: string }[] = []
  for (const o of porId.values()) {
    if (!o || o.complete !== true || typeof o.dir !== 'string' || typeof o.artifactId !== 'string') continue
    saida.push({ dir: o.dir, appName: o.artifactId, exe: typeof o.launchExecutable === 'string' && o.launchExecutable ? o.launchExecutable : undefined })
  }
  return saida
}

export async function jogosEpicV2(): Promise<JogoDetectado[]> {
  const txt = await lerTexto(ARQ_V2)
  if (!txt) return []
  const achados: JogoDetectado[] = []
  for (const i of lerInstalacoesV2(txt)) {
    if (!(await existe(i.dir))) continue
    const exe = i.exe ? join(i.dir, i.exe) : undefined
    achados.push({
      id: idJogo('epic', i.appName), loja: 'epic', idNaLoja: i.appName,
      nome: nomeDaPasta(i.dir.split(/[\\/]/).filter(Boolean).pop() ?? i.appName),
      instalado: true, pasta: i.dir, exe: exe && (await existe(exe)) ? exe : undefined,
      lancar: { tipo: 'uri', uri: `com.epicgames.launcher://apps/${encodeURIComponent(i.appName)}?action=launch&silent=true` },
      desinstalar: { tipo: 'uri', uri: uriDesinstalarEpic(i.appName) }
    })
  }
  return achados
}

export function nomeDaPasta(n: string): string {
  return n.replace(/[_-]+/g, ' ').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/([0-9])([A-Za-z])/g, '$1 $2').replace(/\s+/g, ' ').trim()
}
