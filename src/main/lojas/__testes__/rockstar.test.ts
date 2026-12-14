import { describe, expect, it } from 'vitest'
import { conhecidoPorTitulo, detectorRockstar, ehNaoJogo, ehPastaDeOutraLoja, extrairDoRegistro } from '../rockstar'

describe('títulos conhecidos', () => {
  it('mapeia id do launcher e steamAppId', () => {
    expect(conhecidoPorTitulo('Red Dead Redemption 2')).toMatchObject({ id: 'rdr2', steamAppId: 1174180 })
    expect(conhecidoPorTitulo('Grand Theft Auto V')).toMatchObject({ id: 'gta5', steamAppId: 271590 })
    expect(conhecidoPorTitulo('Grand Theft Auto V Enhanced')?.id).toBe('gta5_gen9')
    expect(conhecidoPorTitulo('Grand Theft Auto IV')).toMatchObject({ id: 'gta4', steamAppId: 12210 })
    expect(conhecidoPorTitulo('L.A. Noire')).toMatchObject({ id: 'lanoire', steamAppId: 110800 })
    expect(conhecidoPorTitulo('Max Payne 3')).toMatchObject({ id: 'mp3', steamAppId: 204100 })
    expect(conhecidoPorTitulo('Jogo Desconhecido')).toBeUndefined()
  })
})

describe('filtros e registro', () => {
  it('ignora Launcher/Social Club e pastas de Steam/Epic', () => {
    expect(ehNaoJogo('Launcher')).toBe(true)
    expect(ehNaoJogo('Rockstar Games Social Club')).toBe(true)
    expect(ehNaoJogo('Max Payne 3')).toBe(false)
    expect(ehPastaDeOutraLoja('C:\\Program Files (x86)\\Steam\\steamapps\\common\\GTA')).toBe(true)
    expect(ehPastaDeOutraLoja('C:\\Users\\x\\Epic Games\\RDR2')).toBe(true)
    expect(ehPastaDeOutraLoja('C:\\Program Files\\Rockstar Games\\GTA V')).toBe(false)
  })

  it('extrai só InstallFolder simples', () => {
    const arvore = new Map<string, Record<string, string>>([
      ['HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Rockstar Games\\Max Payne 3', { installfolder: 'D:\\Jogos\\MP3\\' }],
      ['HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Rockstar Games\\Red Dead Redemption 2', { installfolderepic: 'C:\\Epic\\RDR2' }],
      ['HKEY_LOCAL_MACHINE\\SOFTWARE\\WOW6432Node\\Rockstar Games\\Bully', {}]
    ])
    expect(extrairDoRegistro(arvore)).toEqual([{ titulo: 'Max Payne 3', pasta: 'D:\\Jogos\\MP3' }])
  })
})

describe('detectorRockstar (integração real, só leitura)', () => {
  it('devolve jogos bem formados (pode ser [])', async () => {
    const jogos = await detectorRockstar.detectar()
    console.log('rockstar:', jogos.map((j) => j.nome).join(' | ') || '(nenhum)')
    for (const j of jogos) {
      expect(j.loja).toBe('rockstar')
      expect(j.id).toBe(`rockstar:${j.idNaLoja}`)
      expect(j.nome.length).toBeGreaterThan(0)
      expect(/launcher|social club/i.test(j.nome)).toBe(false)
    }
  }, 60_000)
})
