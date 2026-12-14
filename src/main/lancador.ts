import { registrar } from './log'
// Abre jogos e pastas.
import { shell } from 'electron'
import { spawn } from 'child_process'
import type { ComoLancar } from './lojas/tipos'
import { dadosJogo } from './biblioteca'
import { abrirUri } from './abrirUri'

export async function lancarJogo(id: string): Promise<{ ok: boolean; erro?: string }> {
  const j = dadosJogo(id)
  if (!j) return { ok: false, erro: 'Jogo não encontrado.' }
  const l = j.lancar as ComoLancar | undefined
  try {
    if (!l) {
      if (!j.exe) return { ok: false, erro: 'Não sei como abrir este jogo ainda.' }
      registrar('lançar exe', j.exe)
      spawn(j.exe, [], { cwd: j.pasta, detached: true, stdio: 'ignore' }).unref()
    } else if (l.tipo === 'uri') {
      await abrirUri(l.uri)
    } else if (l.tipo === 'aumid') {
      spawn('explorer.exe', [`shell:AppsFolder\\${l.aumid}`], { detached: true, stdio: 'ignore' }).unref()
    } else {
      const p = spawn(l.caminho, l.args ?? [], { cwd: l.pasta, detached: true, stdio: 'ignore' })
      await new Promise<void>((ok, falha) => {
        p.once('error', falha)
        p.once('spawn', () => ok())
      })
      p.unref()
    }
    return { ok: true }
  } catch (e) {
    return { ok: false, erro: String((e as Error).message ?? e) }
  }
}

/** Pede à loja do jogo para instalar (abre a janela de instalação da própria loja). */
export async function instalarJogo(id: string): Promise<{ ok: boolean; erro?: string }> {
  const j = dadosJogo(id)
  const l = j?.instalar as ComoLancar | undefined
  if (!l) return { ok: false, erro: 'Esta loja ainda não sabe instalar pelo Zenith.' }
  try {
    if (l.tipo === 'uri') await abrirUri(l.uri)
    else if (l.tipo === 'aumid') spawn('explorer.exe', [`shell:AppsFolder\\${l.aumid}`], { detached: true, stdio: 'ignore' }).unref()
    else spawn(l.caminho, l.args ?? [], { cwd: l.pasta, detached: true, stdio: 'ignore' }).unref()
    return { ok: true }
  } catch (e) {
    return { ok: false, erro: String((e as Error).message ?? e) }
  }
}

export async function abrirPasta(id: string): Promise<boolean> {
  const j = dadosJogo(id)
  if (!j?.pasta) return false
  return (await shell.openPath(j.pasta)) === ''
}
