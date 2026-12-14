import { describe, expect, it } from 'vitest'
import { existsSync } from 'fs'
import { detectorEpic, itemEpicParaJogo } from '../epic'

describe('itemEpicParaJogo', () => {
  const item = {
    AppName: 'Sugar',
    DisplayName: 'Celeste',
    InstallLocation: 'C:\\Games\\Celeste',
    LaunchExecutable: 'Celeste.exe',
    CatalogNamespace: 'ns1',
    CatalogItemId: 'item1',
    InstallSize: 12345,
    bIsIncompleteInstall: false,
    AppCategories: ['public', 'games', 'applications']
  }

  it('mapeia os campos', () => {
    const j = itemEpicParaJogo(item)!
    expect(j.id).toBe('epic:Sugar')
    expect(j.nome).toBe('Celeste')
    expect(j.pasta).toBe('C:\\Games\\Celeste')
    expect(j.exe).toBe('C:\\Games\\Celeste\\Celeste.exe')
    expect(j.tamanho).toBe(12345)
    expect(j.lancar).toEqual({
      tipo: 'uri',
      uri: 'com.epicgames.launcher://apps/ns1%3Aitem1%3ASugar?action=launch&silent=true'
    })
  })

  it('ignora incompletos e não-jogos', () => {
    expect(itemEpicParaJogo({ ...item, bIsIncompleteInstall: true })).toBeNull()
    expect(itemEpicParaJogo({ ...item, AppCategories: ['public', 'applications'] })).toBeNull()
    expect(itemEpicParaJogo(null)).toBeNull()
  })
})

describe('detectorEpic (neste PC)', () => {
  it('devolve lista válida (pode ser vazia)', async () => {
    const jogos = await detectorEpic.detectar()
    expect(Array.isArray(jogos)).toBe(true)
    for (const j of jogos) {
      expect(j.id).toBe(`epic:${j.idNaLoja}`)
      expect(j.nome.length).toBeGreaterThan(0)
      if (j.pasta) expect(existsSync(j.pasta)).toBe(true)
    }
    console.log('Epic:', jogos.length, 'jogos')
  })
})
