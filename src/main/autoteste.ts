import { app, BrowserWindow } from 'electron'
import { mkdirSync, writeFileSync } from 'fs'
import { join } from 'path'
import { carregar } from './index'
import { adicionarManual, atualizarBiblioteca, listarJogos, removerManual } from './biblioteca'
import { iniciarVigia, pararVigia, sessoesAtivas } from './vigia'
import { conectarSteam, sincronizarContas } from './contas/gestor'
import { resumoConquistas } from './conquistas'
import { resolverArtes } from './arte'

// Sobe janelas fora da tela (offscreen), tira foto de cada tela e salva em autoteste/.
// Nada aparece na tela do usuário.

const TELAS = ['biblioteca', 'jogo', 'conquistas', 'estatisticas', 'configuracoes', 'sincronizar']

function esperar(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

async function fotografar(win: BrowserWindow, arquivo: string): Promise<void> {
  // espera a tela ter conteúdo (não o "Lendo suas lojas…") e as imagens visíveis terminarem de carregar
  for (let i = 0; i < 40; i++) {
    const pronto = await win.webContents.executeJavaScript(
      `!document.body.innerText.includes('Lendo suas lojas') && [...document.images].every((im) => im.complete)`
    )
    if (pronto) break
    await esperar(250)
  }
  await esperar(2500) // animações de entrada e pintura das capas
  const img = await win.webContents.capturePage()
  writeFileSync(arquivo, img.toPNG())
}

function novaJanela(largura: number, altura: number, transparente = false): BrowserWindow {
  return new BrowserWindow({
    width: largura,
    height: altura,
    show: false,
    frame: false,
    transparent: transparente,
    backgroundColor: transparente ? '#00000000' : '#0B0C0F',
    webPreferences: { preload: join(__dirname, '../preload/index.js'), sandbox: false }
  })
}

// Empacotado o app fica num asar somente leitura: grava no TEMP.
export const pastaAutoteste = (): string =>
  app.isPackaged ? join(app.getPath('temp'), 'zenith_autoteste') : join(app.getAppPath(), 'autoteste')

export async function executarAutoteste(): Promise<boolean> {
  const pasta = pastaAutoteste()
  mkdirSync(pasta, { recursive: true })
  const erros: string[] = []
  try {
    const resumo = await atualizarBiblioteca()
    // Steam: só quando a chave vier por variável de ambiente (nunca fica em arquivo do projeto).
    let linhaSteam = 'steam: sem ZENITH_STEAM_KEY, pulado'
    if (process.env.ZENITH_STEAM_KEY) {
      const t0 = Date.now()
      const c = await conectarSteam(process.env.ZENITH_STEAM_KEY)
      if (!c.ok) erros.push(`steam: ${c.erro}`)
      else {
        const r: any = await sincronizarContas({})
        const rc = resumoConquistas()
        linhaSteam = `steam: ${rc.feitas}/${rc.total} conquistas, ${rc.jogos100.length} jogos 100%, ${Math.round((Date.now() - t0) / 1000)} s; erros: ${(r?.erros ?? []).length}`
        if (rc.total === 0) erros.push('steam: nenhuma conquista sincronizada')
      }
    }
    const artes = await resolverArtes()
    const jogos = listarJogos()
    const relatorio = [
      `detectores: ${JSON.stringify(resumo.porLoja)} em ${resumo.duracaoMs} ms`,
      `erros dos detectores: ${resumo.erros.join(' | ') || 'nenhum'}`,
      `artes achadas por nome: ${artes}`,
      linhaSteam,
      ...jogos.map((j) => `  ${j.loja.padEnd(9)} ${j.instalado ? 'inst ' : 'NAO  '} arte=${j.arteAppId ?? '-'}  ${j.nome}`)
    ].join('\n')
    writeFileSync(join(pasta, 'biblioteca.txt'), relatorio)
    if (jogos.length === 0) erros.push('nenhum jogo detectado')

    // Vigia: o próprio electron.exe vira um "jogo" de mentira; o vigia tem que perceber que ele está aberto.
    const idFalso = adicionarManual(process.execPath, 'Teste do vigia')
    iniciarVigia(() => {})
    let viu = false
    for (let i = 0; i < 30 && !viu; i++) {
      await esperar(500)
      viu = sessoesAtivas().some((s) => s.jogoId === idFalso)
    }
    pararVigia()
    removerManual(idFalso)
    writeFileSync(join(pasta, 'vigia.txt'), viu ? 'OK: o vigia percebeu o processo aberto' : 'FALHOU: o vigia não viu o processo')
    if (!viu) erros.push('vigia não detectou o processo de teste')
    // Uma janela só; troca de tela pelo hash (recarregar arquivo em janela nova falha neste PC).
    const [largura, altura] = (process.env.ZENITH_AUTOTESTE_TAMANHO ?? '1440x900').split('x').map(Number)
    const win = novaJanela(largura || 1440, altura || 900)
    let telaAtual = TELAS[0]
    win.webContents.on('console-message', (_e, nivel, msg) => {
      if (nivel >= 3) erros.push(`[${telaAtual}] ${msg}`)
    })
    await carregar(win, 'index')
    await win.webContents.executeJavaScript('window.__zenithAutoteste = true') // o App só abre o 1º jogo sem id neste modo
    // ZENITH_AUTOTESTE_TELAS="nome=hash[@rolar],..." troca a lista (ex.: jogo com conquistas, tela rolada até o fim).
    const extras = (process.env.ZENITH_AUTOTESTE_TELAS ?? '').split(',').filter(Boolean).map((x) => {
      const [nome, resto] = x.split('=')
      // "nome=hash[@rolar][!seletor CSS]": o seletor é clicado antes da foto (ex.: "sel=perfil!.slot-vazio.fav").
      const [semClique, clicar] = (resto ?? nome).split('!')
      const [hash, rolar] = semClique.split('@')
      return { nome, hash, rolar: rolar !== undefined ? Number(rolar) || 99999 : 0, clicar }
    })
    const lista = extras.length ? extras : TELAS.map((t) => ({ nome: t, hash: t, rolar: 0, clicar: undefined as string | undefined }))
    for (const t of lista) {
      telaAtual = t.nome
      await win.webContents.executeJavaScript(`location.hash = ${JSON.stringify(t.hash)}`)
      if (t.rolar) {
        await esperar(1200)
        await win.webContents.executeJavaScript(`document.querySelector('.conteudo')?.scrollTo(0, ${t.rolar})`)
      }
      if (t.clicar) {
        await esperar(1200)
        const achou = await win.webContents.executeJavaScript(`(() => { const e = document.querySelector(${JSON.stringify(t.clicar)}); e?.click(); return !!e })()`)
        if (!achou) erros.push(`[${t.nome}] não achei ${t.clicar}`)
      }
      await fotografar(win, join(pasta, `${t.nome}.png`))
    }
    win.destroy()
    // Overlay por cima de um "jogo" de mentira (fundo escuro com gradiente).
    const ov = novaJanela(1920, 1080)
    await carregar(ov, 'overlay', 'demo')
    await fotografar(ov, join(pasta, 'overlay.png'))
    ov.destroy()
  } catch (e) {
    erros.push(String(e))
  }
  writeFileSync(join(pasta, 'resultado.txt'), erros.length ? erros.join('\n') : 'OK')
  console.log(erros.length ? `FALHOU:\n${erros.join('\n')}` : `OK: fotos em ${pasta}`)
  return erros.length === 0
}
