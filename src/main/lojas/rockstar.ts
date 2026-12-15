// Detector de jogos do Rockstar Games Launcher. SÓ LEITURA.
// Fontes: HKLM\SOFTWARE\WOW6432Node\Rockstar Games\<Título> (InstallFolder) e entradas de desinstalação com Publisher "Rockstar Games".
// Instalações que pertencem à Steam ou à Epic (InstallFolderSteam/Epic, "Steam App N", "EpicGames-*", pastas steamapps/Epic Games)
// são ignoradas: os detectores dessas lojas já devolvem esses jogos.
import { join, normalize } from 'path'
import type { ComoLancar, Detector, JogoDetectado } from './tipos'
import { idJogo } from './tipos'
import { desinstalarPorLinha, existe, lerRegistro, pastaNormalizada, powershellJson, ErroFonte } from './util'

interface Conhecido {
  id: string
  nome: string
  steamAppId?: number
}

/** Títulos conhecidos (chave = título normalizado) → id do launcher e appid da Steam (só para arte). */
const CONHECIDOS: Record<string, Conhecido> = {
  'red dead redemption 2': { id: 'rdr2', nome: 'Red Dead Redemption 2', steamAppId: 1174180 },
  'grand theft auto v': { id: 'gta5', nome: 'Grand Theft Auto V', steamAppId: 271590 },
  'grand theft auto v enhanced': { id: 'gta5_gen9', nome: 'Grand Theft Auto V Enhanced', steamAppId: 271590 },
  'grand theft auto iv': { id: 'gta4', nome: 'Grand Theft Auto IV', steamAppId: 12210 },
  'grand theft auto iv the complete edition': { id: 'gta4', nome: 'Grand Theft Auto IV', steamAppId: 12210 },
  'l a noire': { id: 'lanoire', nome: 'L.A. Noire', steamAppId: 110800 },
  'la noire': { id: 'lanoire', nome: 'L.A. Noire', steamAppId: 110800 },
  'max payne 3': { id: 'mp3', nome: 'Max Payne 3', steamAppId: 204100 },
  'bully scholarship edition': { id: 'bully', nome: 'Bully: Scholarship Edition', steamAppId: 12200 }
}

function normalizarTitulo(t: string): string {
  return t
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function conhecidoPorTitulo(titulo: string): Conhecido | undefined {
  return CONHECIDOS[normalizarTitulo(titulo)]
}

function slug(t: string): string {
  return normalizarTitulo(t).replace(/ /g, '_') || 'jogo'
}

/** Entradas do registro que não são jogos. */
export function ehNaoJogo(titulo: string): boolean {
  return /^(launcher|steam|rockstar games social club|social club|rockstar games sdk)$/i.test(titulo.trim()) || /social ?club|launcher|\bsdk\b/i.test(titulo)
}

/** A pasta pertence à Steam ou à Epic (outro detector cuida). */
export function ehPastaDeOutraLoja(pasta: string): boolean {
  return /[\\/]steamapps[\\/]/i.test(pasta) || /[\\/]Epic Games[\\/]/i.test(pasta)
}

export interface InstalacaoRockstar {
  titulo: string
  pasta: string
  desinstalar?: ComoLancar
}

/** Extrai (título, InstallFolder) da árvore de `HKLM\...\Rockstar Games`. Só o valor InstallFolder simples (sem sufixo Steam/Epic). */
export function extrairDoRegistro(arvore: Map<string, Record<string, string>>): InstalacaoRockstar[] {
  const r: InstalacaoRockstar[] = []
  for (const [chave, valores] of arvore) {
    const m = /\\Rockstar Games\\([^\\]+)$/i.exec(chave)
    if (!m) continue
    const pasta = valores['installfolder']
    if (!pasta) continue
    r.push({ titulo: m[1], pasta: normalize(pasta).replace(/[\\/]+$/, '') })
  }
  return r
}

interface EntradaDesinstalacao {
  PSChildName?: string
  DisplayName?: string
  Publisher?: string
  InstallLocation?: string
  UninstallString?: string
}

async function doDesinstalador(): Promise<InstalacaoRockstar[]> {
  const entradas = await powershellJson<EntradaDesinstalacao>(
    "Get-ChildItem 'HKLM:\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall','HKLM:\\SOFTWARE\\Microsoft\\Windows\\CurrentVersion\\Uninstall' -ErrorAction SilentlyContinue | ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.Publisher -eq 'Rockstar Games' } | Select-Object PSChildName, DisplayName, Publisher, InstallLocation, UninstallString"
  )
  const r: InstalacaoRockstar[] = []
  for (const e of entradas) {
    const chave = e.PSChildName ?? ''
    if (/^Steam App \d+$/i.test(chave) || /^EpicGames-/i.test(chave)) continue
    const titulo = (e.DisplayName ?? '').trim()
    const pasta = (e.InstallLocation ?? '').replace(/^"|"$/g, '').trim()
    if (!titulo || !pasta) continue
    r.push({ titulo, pasta: normalize(pasta).replace(/[\\/]+$/, ''), desinstalar: desinstalarPorLinha(e.UninstallString) })
  }
  return r
}

async function acharLauncher(): Promise<string | undefined> {
  const arvore = await lerRegistro('HKLM\\SOFTWARE\\WOW6432Node\\Rockstar Games\\Launcher')
  const candidatos: string[] = []
  for (const v of arvore.values()) if (v['installfolder']) candidatos.push(join(v['installfolder'], 'Launcher.exe'))
  const pf = process.env['ProgramFiles'] ?? 'C:\\Program Files'
  candidatos.push(join(pf, 'Rockstar Games', 'Launcher', 'Launcher.exe'))
  for (const c of candidatos) if (await existe(c)) return c
  return undefined
}

export const detectorRockstar: Detector = {
  loja: 'rockstar',
  async detectar(): Promise<JogoDetectado[]> {
    try {
      const [arvore, desinstalador, launcher] = await Promise.all([
        lerRegistro('HKLM\\SOFTWARE\\WOW6432Node\\Rockstar Games', true),
        doDesinstalador(),
        acharLauncher()
      ])
      const todas = [...extrairDoRegistro(arvore), ...desinstalador]
      // a entrada do registro da Rockstar não traz desinstalador: usa o da entrada de Uninstall com a mesma pasta
      const desinstalarPorPasta = new Map<string, ComoLancar>()
      for (const d of desinstalador) if (d.desinstalar) desinstalarPorPasta.set(pastaNormalizada(d.pasta), d.desinstalar)
      const jogos = new Map<string, JogoDetectado>()
      for (const { titulo, pasta, desinstalar } of todas) {
        try {
          if (ehNaoJogo(titulo) || ehPastaDeOutraLoja(pasta) || !(await existe(pasta))) continue
          const conhecido = conhecidoPorTitulo(titulo)
          const idNaLoja = conhecido?.id ?? slug(titulo)
          const id = idJogo('rockstar', idNaLoja)
          if (jogos.has(id)) continue
          jogos.set(id, {
            id,
            loja: 'rockstar',
            idNaLoja,
            nome: conhecido?.nome ?? titulo,
            instalado: true,
            pasta,
            steamAppId: conhecido?.steamAppId,
            desinstalar: desinstalar ?? desinstalarPorPasta.get(pastaNormalizada(pasta)),
            lancar: launcher ? { tipo: 'exe', caminho: launcher, args: ['-launchTitleInFolder', pasta] } : undefined
          })
        } catch {
          /* ignora */
        }
      }
      return [...jogos.values()].sort((a, b) => a.nome.localeCompare(b.nome))
    } catch (e) {
      if (e instanceof ErroFonte) throw e // fonte falhou: não é "nenhum jogo"
      return []
    }
  }
}
