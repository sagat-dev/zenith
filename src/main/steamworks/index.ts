// Marca conquistas na Steam do usuário via Steamworks (igual ao SAM). Só para jogos que ele tem; a UI confirma antes.
import { app } from 'electron'
import { spawn, execFile } from 'child_process'
import { copyFile, mkdir, stat } from 'fs/promises'
import { join, normalize, sep } from 'path'
import { promisify } from 'util'
import { parseVdf } from '../lojas/steam'
import { existe, lerRegistro, lerTexto } from '../lojas/util'
import { NOME_DLL, acharDlls, lerSaida, maisNova, montarArgs, type ResultadoSteamworks } from './util'

const exec = promisify(execFile)
export type { ResultadoSteamworks }

const TIMEOUT_MS = 60_000
let fila: Promise<unknown> = Promise.resolve()

function pastaDll(): string {
  return join(app.getPath('appData'), 'Zenith', 'steamworks')
}

async function bibliotecasSteam(): Promise<string[]> {
  let steam = 'C:\\Program Files (x86)\\Steam'
  for (const v of (await lerRegistro('HKCU\\Software\\Valve\\Steam')).values()) {
    if (v['steampath'] && (await existe(v['steampath']))) steam = normalize(v['steampath'])
  }
  const libs = new Set<string>([steam])
  const txt = await lerTexto(join(steam, 'steamapps', 'libraryfolders.vdf'))
  if (txt) {
    const raiz = parseVdf(txt)['libraryfolders'] ?? {}
    for (const v of Object.values(raiz)) if (v && typeof (v as any).path === 'string') libs.add(normalize((v as any).path))
  }
  return [...libs]
}

/** Garante %APPDATA%\Zenith\steamworks\steam_api64.dll (copiada de um jogo da Steam instalado, a mais nova; recopia se a da Steam for mais nova que a guardada). */
export async function garantirDll(): Promise<string> {
  const destino = join(pastaDll(), NOME_DLL)
  const tem = await existe(destino)
  const dlls = await acharDlls(await bibliotecasSteam())
  const origem = maisNova(dlls)
  if (!origem) {
    if (tem) return destino
    throw new Error('Não achei o steam_api64.dll em nenhum jogo da Steam instalado. Instale (ou baixe) algum jogo da Steam e tente de novo.')
  }
  if (tem) {
    try {
      const mtimeDestino = (await stat(destino)).mtimeMs
      const mtimeOrigem = dlls.find((d) => d.caminho === origem)?.mtime ?? 0
      if (mtimeOrigem <= mtimeDestino) return destino // a guardada já é a mais nova
    } catch {
      /* sem como comparar: recopia */
    }
  }
  await mkdir(pastaDll(), { recursive: true })
  await copyFile(origem, destino)
  return destino
}

async function steamAberta(): Promise<boolean> {
  try {
    const { stdout } = await exec('tasklist', ['/FI', 'IMAGENAME eq steam.exe', '/FO', 'CSV', '/NH'], { windowsHide: true, encoding: 'utf8' })
    return /"steam\.exe"/i.test(stdout)
  } catch {
    return false
  }
}

function caminhoHelper(): string {
  // O build coloca o helper ao lado do index.js do main (out/main/steamworksHelper.js).
  // Empacotado, o processo filho lê do disco (asarUnpack), não de dentro do asar.
  return join(__dirname, 'steamworksHelper.js').replace('app.asar' + sep, 'app.asar.unpacked' + sep)
}

function rodarHelper(args: string[]): Promise<ResultadoSteamworks> {
  return new Promise((resolve) => {
    const filho = spawn(process.execPath, args, { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, windowsHide: true })
    let out = ''
    let err = ''
    let acabou = false
    const fim = (r: ResultadoSteamworks): void => {
      if (acabou) return
      acabou = true
      clearTimeout(t)
      resolve(r)
    }
    const t = setTimeout(() => {
      try {
        if (filho.pid) process.kill(filho.pid) // só o próprio filho
      } catch {
        /* já saiu */
      }
      fim({ ok: false, jaTinha: [], marcadas: [], naoExistem: [], erro: 'A Steam não respondeu em 60 segundos.' })
    }, TIMEOUT_MS)
    filho.stdout.on('data', (d) => (out += d))
    filho.stderr.on('data', (d) => (err += d))
    filho.on('error', (e) => fim({ ok: false, jaTinha: [], marcadas: [], naoExistem: [], erro: 'Não consegui iniciar o helper: ' + e.message }))
    filho.on('close', () => {
      const r = lerSaida(out)
      fim(r ?? { ok: false, jaTinha: [], marcadas: [], naoExistem: [], erro: 'Resposta inválida do helper.' + (err ? ' ' + err.slice(0, 300) : '') })
    })
  })
}

export function marcarNaSteam(appId: number, apiNames: string[], op?: { soLer?: boolean }): Promise<ResultadoSteamworks> {
  const tarefa = async (): Promise<ResultadoSteamworks> => {
    const vazio = { ok: false, jaTinha: [], marcadas: [], naoExistem: [] }
    if (!Number.isInteger(appId) || appId <= 0) return { ...vazio, erro: 'AppID inválido.' }
    if (!apiNames.length) return { ...vazio, erro: 'Nenhuma conquista informada.' }
    if (!(await steamAberta())) return { ...vazio, erro: 'Abra a Steam primeiro.' }
    let dll: string
    try {
      dll = await garantirDll()
    } catch (e) {
      return { ...vazio, erro: (e as Error).message }
    }
    return rodarHelper(montarArgs(caminhoHelper(), dll, appId, apiNames, !!op?.soLer))
  }
  const p = fila.then(tarefa, tarefa)
  fila = p.catch(() => undefined)
  return p
}
