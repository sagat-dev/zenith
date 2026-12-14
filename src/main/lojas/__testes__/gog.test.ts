import { describe, expect, it } from 'vitest'
import { existsSync } from 'fs'
import { detectorGog, jogoGogDeRegistro } from '../gog'

describe('jogoGogDeRegistro', () => {
  const v = { gameid: '123', gamename: 'Jogo X', path: 'C:\\GOG Games\\Jogo X', exe: 'C:\\GOG Games\\Jogo X\\x.exe', workingdir: 'C:\\GOG Games\\Jogo X' }

  it('com Galaxy usa o cliente e args', async () => {
    const j = (await jogoGogDeRegistro(v, 'C:\\Galaxy\\GalaxyClient.exe'))!
    expect(j.id).toBe('gog:123')
    expect(j.nome).toBe('Jogo X')
    expect(j.lancar).toEqual({
      tipo: 'exe',
      caminho: 'C:\\Galaxy\\GalaxyClient.exe',
      args: ['/command=runGame', '/gameId=123', '/path=C:\\GOG Games\\Jogo X']
    })
  })

  it('sem Galaxy lança o exe direto', async () => {
    const j = (await jogoGogDeRegistro(v, null))!
    expect(j.lancar).toEqual({ tipo: 'exe', caminho: v.exe, pasta: v.workingdir })
  })

  it('ignora chave sem gameID', async () => {
    expect(await jogoGogDeRegistro({ gamename: 'x' }, null)).toBeNull()
  })
})

describe('detectorGog (neste PC)', () => {
  it('devolve lista válida (pode ser vazia)', async () => {
    const jogos = await detectorGog.detectar()
    expect(Array.isArray(jogos)).toBe(true)
    for (const j of jogos) {
      expect(j.id).toBe(`gog:${j.idNaLoja}`)
      expect(j.nome.length).toBeGreaterThan(0)
      if (j.pasta) expect(existsSync(j.pasta)).toBe(true)
    }
    console.log('GOG:', jogos.length, 'jogos')
  })
})
