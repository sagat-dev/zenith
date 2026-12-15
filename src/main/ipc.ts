import { registrar } from './log'
import { minimizarPorJogo } from './bandeja'
import { prepararPareamento, salvarChecklist } from './levar'
import { marcarNaSteam } from './steamworks'
// Canais IPC da biblioteca (Fase 1). Tudo que a interface pede passa por aqui.
import { app, BrowserWindow, dialog, ipcMain, shell } from 'electron'
import { createHash } from 'crypto'
import { copyFile, mkdir } from 'fs/promises'
import { reconciliarDuplicatas } from './duplicatas'
import type { OpcoesAtualizacao } from './biblioteca'
import { extname, join } from 'path'
import { apagarArquivoCapa, pastaCapas } from './capas'
import { basename } from 'path'
import { adicionarManual, alterarJogo, atualizarBiblioteca, listarJogos, removerManual } from './biblioteca'
import { abrirPasta, desinstalarJogo, instalarJogo, lancarJogo } from './lancador'
import { conquistasDoJogo, resumoConquistas } from './conquistas'
import { conectarXbox, conectarLoja, conectarSteam, desconectarLoja, desconectarSteam, estadoContas, sincronizarContas } from './contas/gestor'
import { resolverArtes } from './arte'
import { recarregarPastas, sessoesAtivas } from './vigia'
import { ajuste, consultar, definirAjuste, executar } from './banco'
import { lerPossuidosXbox } from './contas/xbox'
import type { NotaUI, SessaoUI, Status } from '../compartilhado/tipos'

const NOMES_LOJA: Record<string, string> = {
  steam: 'Steam', epic: 'Epic', gog: 'GOG', xbox: 'Xbox', ea: 'EA', ubisoft: 'Ubisoft', rockstar: 'Rockstar', modrinth: 'Modrinth', port: 'Zenith'
}
const JANELA_AVISO_MS = 500
const avisoBiblioteca = { ultimo: 0, timer: null as NodeJS.Timeout | null }

function enviar(canal: string, dados?: unknown): void {
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send(canal, dados)
  }
}

/**
 * Avisa todas as janelas. `biblioteca:mudou` é agrupado: o 1º aviso sai na hora (uma ação dele aparece sem atraso) e os
 * seguintes dentro de 500 ms viram UM aviso no fim da janela (progresso de sincronização não inunda a interface).
 */
function avisarTodos(canal: string, dados?: unknown): void {
  if (canal !== 'biblioteca:mudou') return enviar(canal, dados)
  const agora = Date.now()
  if (avisoBiblioteca.timer) return // já tem um aviso final agendado
  const espera = avisoBiblioteca.ultimo + JANELA_AVISO_MS - agora
  if (espera <= 0) {
    avisoBiblioteca.ultimo = agora
    enviar(canal)
    return
  }
  avisoBiblioteca.timer = setTimeout(() => {
    avisoBiblioteca.timer = null
    avisoBiblioteca.ultimo = Date.now()
    enviar(canal)
  }, espera)
  avisoBiblioteca.timer.unref?.()
}

const TIMEOUT_ATUALIZAR_MS = 90_000
let atualizando: Promise<unknown> | null = null
/** Conta as rodadas: quando o prazo estoura, a geração muda e o que a rodada antiga ainda produzir é descartado. */
let geracao = 0

/** Detecta as lojas; depois busca as artes que faltam em segundo plano e avisa a interface (só se algo mudou). */
export function atualizarTudo(op: OpcoesAtualizacao = {}) {
  if (atualizando) return atualizando
  atualizando = (async () => {
    let timer: NodeJS.Timeout | undefined
    const minha = ++geracao
    const vencida = (): boolean => minha !== geracao
    // Prazo global: se algum detector travar, `atualizando` não pode ficar preso para sempre.
    const limite = new Promise<never>((_, falha) => {
      timer = setTimeout(() => {
        geracao++ // a rodada antiga continua rodando, mas o resultado dela não vale mais
        falha(new Error('a detecção das lojas passou do prazo'))
      }, TIMEOUT_ATUALIZAR_MS)
    })
    try {
      const resumo = await Promise.race([atualizarBiblioteca({ ...op, vencida }), limite])
      if (vencida()) return { ...resumo, mudou: false }
      recarregarPastas()
      if (resumo.mudou) avisarTodos('biblioteca:mudou')
      resolverArtes()
        .then((n) => n > 0 && avisarTodos('biblioteca:mudou'))
        .catch(() => {})
      return resumo
    } catch (e) {
      registrar('atualizar biblioteca falhou', (e as Error).message)
      return { porLoja: {}, erros: [String((e as Error).message ?? e)], duracaoMs: 0, mudou: false }
    } finally {
      clearTimeout(timer)
    }
  })().finally(() => (atualizando = null))
  return atualizando
}

/** Biblioteca da conta + conquistas, avisando o progresso para a interface. */
export function sincronizarComAviso(op: { jogoIds?: string[]; forcar?: boolean; lojas?: ('steam' | 'epic' | 'gog' | 'xbox')[] } = {}) {
  return sincronizarContas({
    ...op,
    aoProgresso: (p) => {
      avisarTodos('contas:progresso', p)
      if (p.etapa !== 'conquistas' || p.feitos % 10 === 0) avisarTodos('biblioteca:mudou')
    }
  }).then((r) => {
    try {
      reconciliarDuplicatas() // Epic/Xbox: a conta pode ter criado a "outra metade" de um jogo já detectado
      recarregarPastas()
    } catch (e) {
      registrar('duplicatas: erro', (e as Error).message)
    }
    avisarTodos('biblioteca:mudou')
    avisarTodos('contas:mudou')
    // jogos novos das contas: capas da própria loja (GOG) ou pela busca da Steam
    resolverArtes()
      .then((n) => n > 0 && avisarTodos('biblioteca:mudou'))
      .catch(() => {})
    return r
  })
}

export function registrarIpc(): void {
  ipcMain.handle('app:abrirPastaDados', async () => (await shell.openPath(app.getPath('userData'))) === '')
  ipcMain.handle('app:abrirLog', async () => (await shell.openPath(join(app.getPath('userData'), 'zenith.log'))) === '')
  ipcMain.handle('jogo:instalar', (_e, id: string) => instalarJogo(id))
  ipcMain.handle('jogo:desinstalar', async (e, id: string) => {
    const j = consultar<{ nome: string; loja: string; desinstalar: string | null }>('SELECT nome, loja, desinstalar FROM jogos WHERE id = ?', [id])[0]
    if (!j?.desinstalar) return { ok: false, erro: 'O Zenith ainda não sabe desinstalar este jogo.' }
    const loja = NOMES_LOJA[j.loja] ?? j.loja
    const doLauncher = /"tipo":"uri"/.test(j.desinstalar) // Steam/Epic: a própria loja pede a confirmação
    const opcoes = {
      type: 'warning' as const,
      title: 'Desinstalar jogo',
      message: `Desinstalar ${j.nome}?`,
      detail: doLauncher ? `A ${loja} vai abrir e pedir a confirmação.` : 'O desinstalador do jogo vai abrir.',
      buttons: ['Desinstalar', 'Cancelar'],
      defaultId: 1,
      cancelId: 1,
      noLink: true
    }
    const win = BrowserWindow.fromWebContents(e.sender)
    const r = win ? await dialog.showMessageBox(win, opcoes) : await dialog.showMessageBox(opcoes)
    if (r.response !== 0) return { ok: false, cancelado: true }
    return desinstalarJogo(id, { sessoes: sessoesAtivas, atualizar: () => atualizarTudo() })
  })
  ipcMain.handle('conquistas:doJogo', (_e, id: string) => conquistasDoJogo(id))
  ipcMain.handle('conquistas:resumo', () => resumoConquistas())
  ipcMain.handle('conquistas:atualizarJogo', (_e, id: string) => sincronizarComAviso({ jogoIds: [id], forcar: true }))
  ipcMain.handle('contas:estado', () => estadoContas())
  ipcMain.handle('contas:steam:conectar', async (_e, chave: string, steamId?: string) => {
    const r = await conectarSteam(chave, steamId)
    if (r.ok) {
      avisarTodos('contas:mudou')
      sincronizarComAviso({ lojas: ['steam'] })
    }
    return r
  })
  ipcMain.handle('contas:steam:desconectar', () => {
    desconectarSteam()
    avisarTodos('contas:mudou')
  })
  ipcMain.handle('contas:loja:conectar', async (e, loja: 'epic' | 'gog') => {
    const r = await conectarLoja(loja, BrowserWindow.fromWebContents(e.sender))
    if (r.ok) {
      avisarTodos('contas:mudou')
      sincronizarComAviso({ lojas: [loja] }) // só a loja recém-conectada
    }
    return r
  })
  ipcMain.handle('levar:preparar', (_e, id: string) => prepararPareamento(id))
  ipcMain.handle('levar:checklist', (_e, id: string, nomes: string[]) => salvarChecklist(id, nomes))
  ipcMain.handle('levar:enviar', async (_e, id: string, nomes: string[]) => {
    const p = await prepararPareamento(id)
    if (!p.steamAppId || !p.temNaSteam) return { ok: false, jaTinha: [], marcadas: [], naoExistem: [], erro: 'O jogo precisa estar na sua conta Steam.' }
    // Só manda o que existe no jogo da Steam (a interface já filtra; aqui é a garantia).
    const validos = new Set(p.todasSteam.map((c) => c.apiNome))
    const pedidas = nomes.filter((n) => validos.has(n))
    let r = await marcarNaSteam(p.steamAppId, pedidas)
    // Sem a confirmação da Steam o envio pode ter saído mesmo assim: confere lendo de novo.
    if (!r.ok && /confirma/i.test(r.erro ?? '')) {
      const l = await marcarNaSteam(p.steamAppId, pedidas, { soLer: true })
      const faltam = pedidas.filter((n) => !l.jaTinha.includes(n) && !l.naoExistem.includes(n))
      if (l.ok && faltam.length === 0) r = { ok: true, jaTinha: r.jaTinha, marcadas: pedidas.filter((n) => !r.jaTinha.includes(n) && !l.naoExistem.includes(n)), naoExistem: l.naoExistem }
    }
    registrar(`levar: ${id} -> steam ${p.steamAppId}: ${r.ok ? `${r.marcadas.length} marcadas` : r.erro}`)
    if (r.marcadas.length) {
      const linha = consultar<{ id: string }>("SELECT id FROM jogos WHERE loja = 'steam' AND steam_app_id = ?", [p.steamAppId])[0]
      if (linha) await sincronizarContas({ jogoIds: [linha.id], forcar: true, lojas: ['steam'] }).catch(() => {})
      avisarTodos('biblioteca:mudou')
    }
    return r
  })
  ipcMain.handle('contas:xbox:gamepass', (_e, incluir: boolean) => {
    definirAjuste('xbox:incluir_gamepass', incluir ? '1' : '0')
    avisarTodos('contas:mudou')
    sincronizarComAviso({ lojas: ['xbox'] })
  })
  ipcMain.handle('contas:xbox:gamepass-lista', () => {
    let lista: { titleId: string; nome: string; capa?: string }[] = []
    try {
      const v = JSON.parse(ajuste('xbox:gamepass_lista') ?? '[]')
      if (Array.isArray(v)) lista = v
    } catch { /* lista inválida */ }
    const marcados = lerPossuidosXbox()
    return lista.map((t) => ({ ...t, possuido: marcados.has(String(t.titleId)) }))
  })
  ipcMain.handle('contas:xbox:possuido', (_e, titleId: string, possuido: boolean) => {
    const set = lerPossuidosXbox()
    if (possuido) set.add(String(titleId))
    else set.delete(String(titleId))
    definirAjuste('xbox:possuidos', JSON.stringify([...set]))
    avisarTodos('contas:mudou')
    sincronizarComAviso({ lojas: ['xbox'] })
  })
  ipcMain.handle('contas:xbox:conectar', async (e, clientId: string) => {
    const r = await conectarXbox(clientId, BrowserWindow.fromWebContents(e.sender))
    if (r.ok) {
      avisarTodos('contas:mudou')
      sincronizarComAviso({ lojas: ['xbox'] })
    }
    return r
  })
  ipcMain.handle('contas:loja:desconectar', (_e, loja: 'epic' | 'gog' | 'xbox') => {
    desconectarLoja(loja)
    avisarTodos('contas:mudou')
  })
  ipcMain.handle('contas:sincronizar', () => sincronizarComAviso({ forcar: false }))

  ipcMain.handle('biblioteca:listar', () => listarJogos())
  ipcMain.handle('biblioteca:atualizar', () => atualizarTudo())
  ipcMain.handle('jogo:lancar', async (e, id: string) => {
    const r = await lancarJogo(id)
    if (r.ok) minimizarPorJogo(BrowserWindow.fromWebContents(e.sender))
    return r
  })
  ipcMain.handle('jogo:abrirPasta', (_e, id: string) => abrirPasta(id))
  // capa escolhida por ele: copia a imagem para %APPDATA%\Zenith\capas e vence a arte das lojas
  ipcMain.handle('jogo:trocarCapa', async (e, id: string, remover?: boolean) => {
    const anterior = consultar<{ capa_propria: string | null }>('SELECT capa_propria FROM jogos WHERE id = ?', [id])[0]?.capa_propria
    if (remover) {
      executar('UPDATE jogos SET capa_propria = NULL WHERE id = ?', [id])
      await apagarArquivoCapa(anterior)
    } else {
      const win = BrowserWindow.fromWebContents(e.sender)
      const r = await dialog.showOpenDialog(win!, {
        title: 'Escolha a imagem da capa (de preferência em pé, 600×900)',
        filters: [{ name: 'Imagens', extensions: ['jpg', 'jpeg', 'png', 'webp', 'avif'] }],
        properties: ['openFile']
      })
      if (r.canceled || !r.filePaths[0]) return false
      const ext = extname(r.filePaths[0]).toLowerCase()
      const nome = createHash('sha1').update(id).digest('hex').slice(0, 16) + '-' + Date.now() + ext
      await mkdir(pastaCapas(), { recursive: true })
      await copyFile(r.filePaths[0], join(pastaCapas(), nome))
      executar('UPDATE jogos SET capa_propria = ? WHERE id = ?', [`zarte://arquivo/${nome}`, id])
      await apagarArquivoCapa(anterior) // a capa anterior não fica órfã na pasta
    }
    avisarTodos('biblioteca:mudou')
    return true
  })
  ipcMain.handle('jogo:alterar', (_e, id: string, campos: { status?: Status; nota?: number | null; oculto?: boolean; nome?: string }) => {
    alterarJogo(id, campos)
    if (campos.oculto !== undefined) recarregarPastas()
    avisarTodos('biblioteca:mudou')
  })
  ipcMain.handle('jogo:remover', (_e, id: string) => {
    removerManual(id)
    recarregarPastas()
    avisarTodos('biblioteca:mudou')
  })
  ipcMain.handle('jogo:adicionar', async (e) => {
    const win = BrowserWindow.fromWebContents(e.sender)!
    const r = await dialog.showOpenDialog(win, {
      title: 'Escolha o executável do jogo',
      filters: [{ name: 'Programas', extensions: ['exe', 'bat', 'lnk'] }],
      properties: ['openFile']
    })
    if (r.canceled || !r.filePaths[0]) return null
    const id = adicionarManual(r.filePaths[0])
    recarregarPastas()
    resolverArtes().finally(() => avisarTodos('biblioteca:mudou'))
    avisarTodos('biblioteca:mudou')
    return { id, nome: basename(r.filePaths[0]) }
  })
  ipcMain.handle('jogo:sessoes', (_e, id: string): SessaoUI[] =>
    consultar<{ inicio: number; fim: number }>('SELECT inicio, COALESCE(fim, inicio) AS fim FROM sessoes WHERE jogo_id = ? ORDER BY inicio DESC LIMIT 200', [id])
  )
  ipcMain.handle('sessoes:todas', (): (SessaoUI & { jogoId: string })[] =>
    consultar<{ jogoId: string; inicio: number; fim: number }>('SELECT jogo_id AS jogoId, inicio, COALESCE(fim, inicio) AS fim FROM sessoes ORDER BY inicio')
  )
  ipcMain.handle('sessoes:ativas', () => sessoesAtivas())
  ipcMain.handle('notas:listar', (_e, id: string): NotaUI[] =>
    consultar<NotaUI>('SELECT id, jogo_id AS jogoId, criada_em AS criadaEm, minuto_sessao AS minutoSessao, texto FROM notas WHERE jogo_id = ? ORDER BY criada_em DESC', [id])
  )
  ipcMain.handle('notas:adicionar', (_e, id: string, texto: string) => {
    if (!texto.trim()) return
    const ativa = sessoesAtivas().find((s) => s.jogoId === id)
    const minuto = ativa ? Math.floor((Date.now() - ativa.inicio) / 60000) : null
    executar('INSERT INTO notas (jogo_id, criada_em, minuto_sessao, texto) VALUES (?, ?, ?, ?)', [id, Date.now(), minuto, texto.trim()])
    avisarTodos('notas:mudou', id)
  })
  ipcMain.handle('notas:apagar', (_e, notaId: number, jogoId: string) => {
    executar('DELETE FROM notas WHERE id = ?', [notaId])
    avisarTodos('notas:mudou', jogoId)
  })
}

export { avisarTodos }
