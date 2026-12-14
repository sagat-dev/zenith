import { describe, expect, it } from 'vitest'
import { detectorEa, parseInstallerData } from '../ea'

const XML = `<?xml version="1.0" encoding="utf-8"?>
<DiPManifest version="4.0">
  <gameTitles>
    <gameTitle locale="en_US">Need for Speed &amp; Co</gameTitle>
    <gameTitle locale="pt_BR">Need for Speed Heat</gameTitle>
  </gameTitles>
  <contentIDs><contentID>1039093</contentID><contentID>1039094</contentID></contentIDs>
  <runtime><launcher><name>Jogo</name><filePath>[HKEY_LOCAL_MACHINE\\SOFTWARE\\X]\\heat.exe</filePath></launcher></runtime>
</DiPManifest>`

describe('parseInstallerData', () => {
  it('prefere pt_BR e lê os contentIDs', () => {
    const d = parseInstallerData(XML)
    expect(d.titulo).toBe('Need for Speed Heat')
    expect(d.contentIds).toEqual(['1039093', '1039094'])
    expect(d.exe).toBeUndefined() // caminho com referência de registro
  })

  it('cai para en_US, depois para o primeiro; exe simples', () => {
    const d = parseInstallerData(
      '<DiPManifest><gameTitles><gameTitle locale="de_DE">Titel</gameTitle><gameTitle locale="en_US">Title</gameTitle></gameTitles><runtime><launcher><filePath>game.exe</filePath></launcher></runtime></DiPManifest>'
    )
    expect(d.titulo).toBe('Title')
    expect(d.exe).toBe('game.exe')
    expect(parseInstallerData('<gameTitle locale="fr_FR">Seul</gameTitle>').titulo).toBe('Seul')
    expect(parseInstallerData('<x/>')).toEqual({ titulo: undefined, contentIds: [], exe: undefined })
  })
})

describe('detectorEa (integração real, só leitura)', () => {
  it('devolve jogos bem formados (pode ser [])', async () => {
    const jogos = await detectorEa.detectar()
    console.log('ea:', jogos.map((j) => j.nome).join(' | ') || '(nenhum)')
    for (const j of jogos) {
      expect(j.loja).toBe('ea')
      expect(j.id).toBe(`ea:${j.idNaLoja}`)
      expect(j.nome.length).toBeGreaterThan(0)
    }
  }, 60_000)
})
