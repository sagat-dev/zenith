// Detector de jogos do Ubisoft Connect (antigo Uplay). SÓ LEITURA.
// Registro: HKLM\SOFTWARE\WOW6432Node\Ubisoft\Launcher\Installs\<idUplay> → InstallDir.
import { basename, normalize } from 'path'
import type { ComoLancar, Detector, JogoDetectado } from './tipos'
import { idJogo } from './tipos'
import { desinstalarPorLinha, existe, lerRegistro, ErroFonte } from './util'

export interface InstalacaoUbisoft {
  id: string
  dir: string
}

/** Extrai (id Uplay, InstallDir) da árvore de `...\Ubisoft\Launcher\Installs` (chaves já em formato `reg query`). */
export function extrairInstalacoes(arvore: Map<string, Record<string, string>>): InstalacaoUbisoft[] {
  const r: InstalacaoUbisoft[] = []
  for (const [chave, valores] of arvore) {
    const m = /\\Installs\\([^\\]+)$/i.exec(chave)
    if (!m) continue
    const dir = valores['installdir']
    if (!dir) continue
    r.push({ id: m[1], dir: normalize(dir.replace(/\//g, '\\')).replace(/[\\/]+$/, '') })
  }
  return r
}

async function dadosDesinstalacao(id: string): Promise<{ nome?: string; desinstalar?: ComoLancar }> {
  const chave = `HKLM\\SOFTWARE\\WOW6432Node\\Microsoft\\Windows\\CurrentVersion\\Uninstall\\Uplay Install ${id}`
  const arvore = await lerRegistro(chave)
  for (const v of arvore.values()) {
    if (v['displayname'] || v['uninstallstring']) return { nome: v['displayname']?.trim() || undefined, desinstalar: desinstalarPorLinha(v['uninstallstring']) }
  }
  return {}
}

export const detectorUbisoft: Detector = {
  loja: 'ubisoft',
  async detectar(): Promise<JogoDetectado[]> {
    try {
      const [a, b] = await Promise.all([
        lerRegistro('HKLM\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs', true),
        lerRegistro('HKLM\\SOFTWARE\\Ubisoft\\Launcher\\Installs', true)
      ])
      const instalacoes = [...extrairInstalacoes(a), ...extrairInstalacoes(b)]
      const jogos = new Map<string, JogoDetectado>()
      for (const { id, dir } of instalacoes) {
        try {
          if (jogos.has(idJogo('ubisoft', id)) || !(await existe(dir))) continue
          const reg = await dadosDesinstalacao(id)
          const nome = reg.nome ?? basename(dir)
          jogos.set(idJogo('ubisoft', id), {
            id: idJogo('ubisoft', id),
            loja: 'ubisoft',
            idNaLoja: id,
            nome,
            instalado: true,
            pasta: dir,
            lancar: { tipo: 'uri', uri: `uplay://launch/${id}/0` },
            desinstalar: reg.desinstalar
          })
        } catch {
          /* ignora */
        }
      }
      return [...jogos.values()].sort((x, y) => x.nome.localeCompare(y.nome))
    } catch (e) {
      if (e instanceof ErroFonte) throw e // fonte falhou: não é "nenhum jogo"
      return []
    }
  }
}
