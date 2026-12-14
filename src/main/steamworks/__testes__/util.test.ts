import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { mkdtempSync, mkdirSync, writeFileSync, utimesSync, rmSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { acharDlls, maisNova, montarArgs, decodificarNomes, lerSaida } from '../util'

let raiz: string
beforeAll(() => {
  raiz = mkdtempSync(join(tmpdir(), 'zenith-sw-test-'))
  const velha = join(raiz, 'steamapps', 'common', 'A', 'bin')
  const nova = join(raiz, 'steamapps', 'common', 'B')
  const funda = join(raiz, 'steamapps', 'common', 'C', '1', '2', '3', '4', '5', '6')
  for (const d of [velha, nova, funda]) mkdirSync(d, { recursive: true })
  writeFileSync(join(velha, 'steam_api64.dll'), 'x')
  writeFileSync(join(nova, 'STEAM_API64.DLL'), 'y')
  writeFileSync(join(funda, 'steam_api64.dll'), 'z')
  utimesSync(join(velha, 'steam_api64.dll'), new Date(2020, 1, 1), new Date(2020, 1, 1))
})
afterAll(() => rmSync(raiz, { recursive: true, force: true }))

describe('steamworks util', () => {
  it('acha dlls com limite de profundidade e escolhe a mais nova', async () => {
    const d = await acharDlls([raiz, join(raiz, 'inexistente')])
    expect(d).toHaveLength(2)
    expect(maisNova(d)).toBe(join(raiz, 'steamapps', 'common', 'B', 'STEAM_API64.DLL'))
    expect(maisNova([])).toBeNull()
  })
  it('monta argumentos e decodifica nomes', () => {
    const nomes = ['ACH "1"', 'é ção']
    const a = montarArgs('h.js', 'x.dll', 1687950, nomes, true)
    expect(a.slice(0, 5)).toEqual(['h.js', '--dll', 'x.dll', '--appid', '1687950'])
    expect(a).toContain('--ler')
    expect(decodificarNomes(a[a.indexOf('--nomes') + 1])).toEqual(nomes)
    expect(montarArgs('h.js', 'x', 1, [], false)).not.toContain('--ler')
  })
  it('lê a saída ignorando ruído', () => {
    const r = lerSaida('lixo\n{"ok":true,"jaTinha":["A"],"marcadas":["B"],"naoExistem":[]}\n')
    expect(r).toEqual({ ok: true, jaTinha: ['A'], marcadas: ['B'], naoExistem: [] })
    expect(lerSaida('{"ok":false,"erro":"x"}')?.erro).toBe('x')
    expect(lerSaida('nada')).toBeNull()
  })
})
