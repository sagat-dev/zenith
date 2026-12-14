import { describe, expect, it } from 'vitest'
import { detectorModrinth, nomeInstancia, parseProfileJson } from '../modrinth'

describe('parse do profile.json', () => {
  it('lê name ou metadata.name', () => {
    expect(parseProfileJson('{"name":" Minha Run "}')).toBe('Minha Run')
    expect(parseProfileJson('{"metadata":{"name":"Outra"}}')).toBe('Outra')
    expect(parseProfileJson('{}')).toBeUndefined()
    expect(parseProfileJson('não é json')).toBeUndefined()
  })

  it('formata o nome da instância', () => {
    expect(nomeInstancia('Vanilla +')).toBe('Minecraft · Vanilla +')
  })
})

describe('detectorModrinth (integração real, só leitura)', () => {
  it('devolve instâncias bem formadas (pode ser [])', async () => {
    const jogos = await detectorModrinth.detectar()
    console.log('modrinth:', jogos.map((j) => j.nome).join(' | ') || '(nenhum)')
    for (const j of jogos) {
      expect(j.loja).toBe('modrinth')
      expect(j.id).toBe(`modrinth:${j.idNaLoja}`)
      expect(j.nome.startsWith('Minecraft · ')).toBe(true)
      expect(j.steamAppId).toBeUndefined()
    }
  }, 60_000)
})
