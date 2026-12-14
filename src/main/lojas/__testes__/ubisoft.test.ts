import { describe, expect, it } from 'vitest'
import { detectorUbisoft, extrairInstalacoes } from '../ubisoft'

describe('extrairInstalacoes', () => {
  it('lê id e InstallDir (normalizando barras)', () => {
    const arvore = new Map<string, Record<string, string>>([
      ['HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs', {}],
      ['HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs\\5059', { installdir: 'C:/Program Files (x86)/Ubisoft/Ubisoft Game Launcher/games/Jogo/' }],
      ['HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Ubisoft\\Launcher\\Installs\\1', {}]
    ])
    expect(extrairInstalacoes(arvore)).toEqual([{ id: '5059', dir: 'C:\\Program Files (x86)\\Ubisoft\\Ubisoft Game Launcher\\games\\Jogo' }])
  })
})

describe('detectorUbisoft (integração real, só leitura)', () => {
  it('devolve jogos bem formados (pode ser [])', async () => {
    const jogos = await detectorUbisoft.detectar()
    console.log('ubisoft:', jogos.map((j) => j.nome).join(' | ') || '(nenhum)')
    for (const j of jogos) {
      expect(j.loja).toBe('ubisoft')
      expect(j.id).toBe(`ubisoft:${j.idNaLoja}`)
      expect(j.nome.length).toBeGreaterThan(0)
      expect(j.lancar).toEqual({ tipo: 'uri', uri: `uplay://launch/${j.idNaLoja}/0` })
    }
  }, 60_000)
})
