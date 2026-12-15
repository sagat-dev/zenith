import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({ shell: { openExternal: vi.fn(), openPath: vi.fn() }, app: { getPath: () => '.' } }))
vi.mock('../log', () => ({ registrar: vi.fn() }))

import { abrirBanco, executar } from '../banco'
import { DETECTORES, __limparPendencias, atualizarBiblioteca, listarJogos } from '../biblioteca'
import { RELER_DEPOIS_MS, desinstalarJogo, exeDeDesinstalacaoValido, interpretarLinhaDesinstalar, pfnValido } from '../lancador'
import { jogoGogDeRegistro } from '../lojas/gog'
import { itemEpicParaJogo, uriDesinstalarEpic } from '../lojas/epic'
import { desinstalarPelaPasta, desinstalarPorLinha } from '../lojas/util'
import { uriSegura } from '../abrirUri'
import type { ComoLancar, Detector, JogoDetectado } from '../lojas/tipos'

describe('interpretarLinhaDesinstalar', () => {
  it('exe entre aspas com argumentos', () => {
    expect(interpretarLinhaDesinstalar('"C:\\Games\\Meu Jogo\\unins000.exe" /SILENT /LOG="C:\\x y\\a.log"')).toEqual({
      exe: 'C:\\Games\\Meu Jogo\\unins000.exe',
      args: ['/SILENT', '/LOG=C:\\x y\\a.log']
    })
  })
  it('exe entre aspas sem argumentos', () => {
    expect(interpretarLinhaDesinstalar('"C:\\Jogo\\uninstall.exe"')).toEqual({ exe: 'C:\\Jogo\\uninstall.exe', args: [] })
  })
  it('sem aspas: o exe vai até o primeiro .exe, mesmo com espaços no caminho', () => {
    expect(interpretarLinhaDesinstalar('C:\\Program Files (x86)\\Jogo Legal\\unins000.exe /VERYSILENT')).toEqual({
      exe: 'C:\\Program Files (x86)\\Jogo Legal\\unins000.exe',
      args: ['/VERYSILENT']
    })
    expect(interpretarLinhaDesinstalar('C:\\Jogo\\un.exe')).toEqual({ exe: 'C:\\Jogo\\un.exe', args: [] })
  })
  it('MsiExec /I{GUID} vira /X{GUID}', () => {
    expect(interpretarLinhaDesinstalar('MsiExec.exe /I{12345678-AAAA-BBBB-CCCC-1234567890AB}')).toEqual({
      exe: 'MsiExec.exe',
      args: ['/X{12345678-AAAA-BBBB-CCCC-1234567890AB}']
    })
    expect(interpretarLinhaDesinstalar('MsiExec.exe /i {AB} /qn')?.args).toEqual(['/X', '{AB}', '/qn'])
    // já /X: não muda; e outro exe com /I não é tocado
    expect(interpretarLinhaDesinstalar('MsiExec.exe /X{AB}')?.args).toEqual(['/X{AB}'])
    expect(interpretarLinhaDesinstalar('"C:\\a\\setup.exe" /I{AB}')?.args).toEqual(['/I{AB}'])
  })
  it('expande %VARIAVEIS% do exe', () => {
    expect(interpretarLinhaDesinstalar('%ProgramFiles%\\Jogo\\unins.exe -u', { ProgramFiles: 'C:\\Program Files' })).toEqual({
      exe: 'C:\\Program Files\\Jogo\\unins.exe',
      args: ['-u']
    })
  })
  it('recusa o que não é um .exe', () => {
    expect(interpretarLinhaDesinstalar('')).toBeNull()
    expect(interpretarLinhaDesinstalar('rundll32 shell32.dll,Foo')).toBeNull()
    expect(interpretarLinhaDesinstalar('"C:\\a\\b.bat" /x')).toBeNull()
    expect(interpretarLinhaDesinstalar('"sem fechar')).toBeNull()
  })
  it('valida o exe: absoluto precisa existir; só o MsiExec pode ser relativo', () => {
    expect(exeDeDesinstalacaoValido('C:\\a\\b.exe', () => true)).toBe(true)
    expect(exeDeDesinstalacaoValido('C:\\a\\b.exe', () => false)).toBe(false)
    expect(exeDeDesinstalacaoValido('MsiExec.exe', () => false)).toBe(true)
    expect(exeDeDesinstalacaoValido('cmd.exe', () => true)).toBe(false)
  })
})

describe('pfnValido', () => {
  it('aceita PackageFamilyName', () => {
    expect(pfnValido('Microsoft.MinecraftUWP_8wekyb3d8bbwe')).toBe(true)
    expect(pfnValido('A-b.c1_abcdefghjkmnp')).toBe(true)
  })
  it('recusa o que pode virar injeção ou não é PFN', () => {
    expect(pfnValido('')).toBe(false)
    expect(pfnValido('Jogo_8wekyb3d8bbw')).toBe(false) // 12 caracteres
    expect(pfnValido('Jogo_8wekyb3d8bbwee')).toBe(false) // 14
    expect(pfnValido('Jogo_8WEKYB3D8BBWE')).toBe(false)
    expect(pfnValido("Jogo'; calc; '_8wekyb3d8bbwe")).toBe(false)
    expect(pfnValido('Jogo bom_8wekyb3d8bbwe')).toBe(false)
    expect(pfnValido('Jogo_8wekyb3d8bbwe\n')).toBe(false)
    expect(pfnValido('Jogo!App')).toBe(false)
  })
})

describe('montagem do `desinstalar` por loja', () => {
  it('Epic: link de desinstalação passa na allowlist de links', () => {
    const uri = uriDesinstalarEpic('Heather')
    expect(uri).toBe('com.epicgames.launcher://apps/Heather?action=uninstall&silent=false')
    expect(uriSegura(uri)).toBe(true)
    expect(uriDesinstalarEpic('app', 'ns', 'item')).toBe('com.epicgames.launcher://apps/ns%3Aitem%3Aapp?action=uninstall&silent=false')
    const j = itemEpicParaJogo({ AppName: 'Sugar', DisplayName: 'Jogo', CatalogNamespace: 'ns', CatalogItemId: 'it', InstallLocation: 'C:\\E\\Jogo', AppCategories: ['games'] })
    expect(j?.desinstalar).toEqual({ tipo: 'uri', uri: 'com.epicgames.launcher://apps/ns%3Ait%3ASugar?action=uninstall&silent=false' })
  })
  it('GOG: uninstallcommand do registro', async () => {
    const j = await jogoGogDeRegistro({ gameid: '123', gamename: 'Jogo GOG', uninstallcommand: '"C:\\GOG\\Jogo\\unins000.exe"' }, null)
    expect(j?.desinstalar).toEqual({ tipo: 'cmd', linha: '"C:\\GOG\\Jogo\\unins000.exe"' })
    const sem = await jogoGogDeRegistro({ gameid: '124', gamename: 'Outro' }, null)
    expect(sem?.desinstalar).toBeUndefined()
  })
  it('EA/genérico: acha a UninstallString pela InstallLocation normalizada', () => {
    const arvore = new Map([
      ['HKEY_LOCAL_MACHINE\\...\\Outro', { installlocation: 'C:\\Outro', uninstallstring: 'x.exe' }],
      ['HKEY_LOCAL_MACHINE\\...\\Jogo', { installlocation: 'c:/EA Games/Jogo/', uninstallstring: '"C:\\EA Games\\Jogo\\__Installer\\unins.exe"' }]
    ])
    expect(desinstalarPelaPasta([arvore], 'C:\\EA Games\\Jogo')).toEqual({ tipo: 'cmd', linha: '"C:\\EA Games\\Jogo\\__Installer\\unins.exe"' })
    expect(desinstalarPelaPasta([arvore], 'C:\\EA Games\\Nada')).toBeUndefined()
    expect(desinstalarPelaPasta([arvore], undefined)).toBeUndefined()
  })
  it('linha vazia não vira comando', () => {
    expect(desinstalarPorLinha('  ')).toBeUndefined()
    expect(desinstalarPorLinha(undefined)).toBeUndefined()
  })
})

describe('desinstalarJogo (sempre com executor falso)', () => {
  const cmd: ComoLancar = { tipo: 'cmd', linha: '"C:\\Jogo\\unins000.exe"' }
  const jogo = (id: string, extra: Partial<JogoDetectado> = {}): JogoDetectado => ({
    id: `steam:${id}`, loja: 'steam', idNaLoja: id, nome: `Jogo ${id}`, instalado: true, pasta: `C:\\steam\\${id}`, ...extra
  })
  let lista: JogoDetectado[]
  const original = [...DETECTORES]

  beforeAll(async () => {
    await abrirBanco(':memory:')
  })
  afterAll(() => {
    DETECTORES.splice(0, DETECTORES.length, ...original)
  })
  beforeEach(async () => {
    __limparPendencias()
    executar('DELETE FROM jogos')
    const falso: Detector = { loja: 'steam', detectar: async () => lista }
    DETECTORES.splice(0, DETECTORES.length, falso)
    lista = [jogo('1', { desinstalar: cmd }), jogo('2'), jogo('3', { desinstalar: cmd })]
    await atualizarBiblioteca()
  })

  const deps = (extra: Partial<Parameters<typeof desinstalarJogo>[1]> = {}) => {
    const executor = vi.fn(async () => {})
    const agendados: number[] = []
    const atualizar = vi.fn()
    return {
      executor, agendados, atualizar,
      d: { sessoes: () => [], atualizar, executor, agendar: (fn: () => void, ms: number) => { agendados.push(ms); fn() }, ...extra }
    }
  }

  it('podeDesinstalar só com a coluna preenchida e jogo instalado', async () => {
    const por = Object.fromEntries(listarJogos().map((j) => [j.id, j.podeDesinstalar]))
    expect(por).toEqual({ 'steam:1': true, 'steam:2': false, 'steam:3': true })
    lista = [jogo('1', { desinstalar: cmd }), jogo('3', { desinstalar: cmd, instalado: false })]
    await atualizarBiblioteca()
    expect(listarJogos().find((j) => j.id === 'steam:3')?.podeDesinstalar).toBe(false)
  })

  it('executa o desinstalador e agenda duas releituras', async () => {
    const { d, executor, agendados, atualizar } = deps()
    expect(await desinstalarJogo('steam:1', d)).toEqual({ ok: true })
    expect(executor).toHaveBeenCalledWith(cmd)
    expect(agendados).toEqual(RELER_DEPOIS_MS)
    expect(atualizar).toHaveBeenCalledTimes(2)
  })

  it('recusa jogo em sessão ativa, sem executar nada', async () => {
    const { d, executor, atualizar } = deps({ sessoes: () => [{ jogoId: 'steam:1' }] })
    const r = await desinstalarJogo('steam:1', d)
    expect(r.ok).toBe(false)
    expect(r.erro).toMatch(/feche o jogo/i)
    expect(executor).not.toHaveBeenCalled()
    expect(atualizar).not.toHaveBeenCalled()
  })

  it('recusa jogo sem `desinstalar`, inexistente ou já desinstalado', async () => {
    const { d, executor } = deps()
    expect((await desinstalarJogo('steam:2', d)).ok).toBe(false)
    expect((await desinstalarJogo('steam:999', d)).ok).toBe(false)
    executar("UPDATE jogos SET instalado = 0 WHERE id = 'steam:3'")
    expect((await desinstalarJogo('steam:3', d)).ok).toBe(false)
    expect(executor).not.toHaveBeenCalled()
  })

  it('erro do executor volta como mensagem e não agenda releitura', async () => {
    const { d, agendados } = deps({ executor: async () => { throw new Error('Não consegui abrir o desinstalador: o programa não foi encontrado.') } })
    const r = await desinstalarJogo('steam:1', d)
    expect(r).toEqual({ ok: false, erro: 'Não consegui abrir o desinstalador: o programa não foi encontrado.' })
    expect(agendados).toEqual([])
  })
})
