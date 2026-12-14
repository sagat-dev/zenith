import { describe, expect, it } from 'vitest'
import { existsSync } from 'fs'
import { contaSteamLocal, detectorSteam, parseVdf } from '../steam'

describe('parseVdf', () => {
  it('lê blocos aninhados, escapes e comentários', () => {
    const t = `"AppState"
{
\t"appid"\t\t"2161700"
\t"name"\t\t"Persona 3 Reload"
\t"path"\t\t"D:\\\\Jogos\\\\Steam"
\t"citacao"\t"ele disse \\"oi\\""
\t// comentário
\t"UserConfig"
\t{
\t\t"language"\t\t"brazilian"
\t\t"fundo" { "a" "1" }
\t}
}`
    const v = parseVdf(t)
    expect(v.AppState.appid).toBe('2161700')
    expect(v.AppState.name).toBe('Persona 3 Reload')
    expect(v.AppState.path).toBe('D:\\Jogos\\Steam')
    expect(v.AppState.citacao).toBe('ele disse "oi"')
    expect(v.AppState.UserConfig.language).toBe('brazilian')
    expect(v.AppState.UserConfig.fundo.a).toBe('1')
  })

  it('devolve objeto vazio para texto vazio', () => {
    expect(parseVdf('')).toEqual({})
  })
})

describe('detectorSteam (neste PC)', () => {
  it('acha jogos no formato certo, com P3R e sem 228980', async () => {
    const jogos = await detectorSteam.detectar()
    expect(jogos.length).toBeGreaterThan(0)
    for (const j of jogos) {
      expect(j.loja).toBe('steam')
      expect(j.id).toBe(`steam:${j.idNaLoja}`)
      expect(j.nome.length).toBeGreaterThan(0)
      expect(j.instalado).toBe(true)
      expect(j.lancar).toEqual({ tipo: 'uri', uri: `steam://rungameid/${j.idNaLoja}` })
      expect(j.steamAppId).toBe(Number(j.idNaLoja))
      if (j.pasta) expect(existsSync(j.pasta)).toBe(true)
    }
    expect(jogos.some((j) => j.idNaLoja === '2161700')).toBe(true)
    expect(jogos.some((j) => j.idNaLoja === '228980')).toBe(false)
    console.log('Steam:', jogos.map((j) => `${j.nome} (${j.idNaLoja})`).join(' | '))
  })

  it('contaSteamLocal não lança', async () => {
    const c = await contaSteamLocal()
    expect(typeof c).toBe('object')
  })
})
