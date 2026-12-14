// Detector das instâncias do Modrinth App (Minecraft). SÓ LEITURA, sem abrir o app.db (SQLite).
// Cada pasta de `<dados>\profiles\` é uma instância; `profile.json` (se existir) pode trazer o nome.
import { readdir } from 'fs/promises'
import { join } from 'path'
import type { Detector, JogoDetectado } from './tipos'
import { idJogo } from './tipos'
import { existe, lerTexto } from './util'

/** Nome amigável dentro de um profile.json (campo `name`, ou `metadata.name`). */
export function parseProfileJson(texto: string): string | undefined {
  try {
    const j = JSON.parse(texto) as { name?: unknown; metadata?: { name?: unknown } }
    const n = typeof j?.name === 'string' ? j.name : typeof j?.metadata?.name === 'string' ? j.metadata.name : undefined
    return n?.trim() || undefined
  } catch {
    return undefined
  }
}

export function nomeInstancia(nome: string): string {
  return `Minecraft · ${nome}`
}

function pastasDados(): string[] {
  const appdata = process.env.APPDATA
  if (!appdata) return []
  return [join(appdata, 'ModrinthApp'), join(appdata, 'com.modrinth.theseus')]
}

async function acharExe(): Promise<string | undefined> {
  const local = process.env.LOCALAPPDATA
  if (!local) return undefined
  const candidatos = [
    join(local, 'Programs', 'ModrinthApp', 'Modrinth App.exe'),
    join(local, 'Programs', 'Modrinth App', 'Modrinth App.exe'),
    join(local, 'Modrinth App', 'Modrinth App.exe'),
    join(local, 'ModrinthApp', 'Modrinth App.exe'),
    join(local, 'Programs', 'ModrinthApp', 'ModrinthApp.exe'),
    join(local, 'Programs', 'Modrinth App', 'ModrinthApp.exe')
  ]
  for (const c of candidatos) if (await existe(c)) return c
  return undefined
}

export const detectorModrinth: Detector = {
  loja: 'modrinth',
  async detectar(): Promise<JogoDetectado[]> {
    try {
      const exe = await acharExe()
      const jogos = new Map<string, JogoDetectado>()
      for (const base of pastasDados()) {
        let itens
        try {
          itens = await readdir(join(base, 'profiles'), { withFileTypes: true })
        } catch {
          continue
        }
        for (const item of itens) {
          if (!item.isDirectory() || item.name.startsWith('.')) continue
          const pasta = join(base, 'profiles', item.name)
          const id = idJogo('modrinth', item.name)
          if (jogos.has(id)) continue
          const json = await lerTexto(join(pasta, 'profile.json'))
          const nome = (json ? parseProfileJson(json) : undefined) ?? item.name
          jogos.set(id, {
            id,
            loja: 'modrinth',
            idNaLoja: item.name,
            nome: nomeInstancia(nome),
            instalado: true,
            pasta,
            lancar: exe ? { tipo: 'exe', caminho: exe } : undefined
          })
        }
      }
      return [...jogos.values()].sort((a, b) => a.nome.localeCompare(b.nome))
    } catch {
      return []
    }
  }
}
