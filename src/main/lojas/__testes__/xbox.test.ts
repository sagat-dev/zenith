import { describe, expect, it } from 'vitest'
import { detectorXbox, ehMsResource, familyName, parseAppxManifest, parseMicrosoftGameConfig, publisherId } from '../xbox'

const CONFIG = `<?xml version="1.0" encoding="utf-8"?>
<Game configVersion="1">
  <Identity Name="Microsoft.MinecraftUWP" Publisher="CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US" Version="1.0.0.0" />
  <ShellVisuals DefaultDisplayName="Minecraft for Windows &amp; Cia" PublisherDisplayName="Microsoft Studios" />
  <ExecutableList>
    <!-- <Executable Name="Comentado.exe" Id="Game" /> -->
    <Executable Name="Dev.exe" TargetDeviceFamily="PC" IsDevOnly="true" />
    <Executable Name="Outro.exe" TargetDeviceFamily="Scarlett" />
    <Executable Name="Minecraft.Windows.exe" TargetDeviceFamily="PC" Id="Game" />
  </ExecutableList>
</Game>`

const MANIFESTO = `<Package><Identity Name="X.Jogo" Publisher="CN=ABC" Version="1.0.0.0"/>
<Properties><DisplayName>ms-resource:AppName</DisplayName></Properties>
<Applications><Application Id="App" Executable="GameLaunchHelper.exe">
<uap:VisualElements DisplayName="ms-resource:AppName" Square150x150Logo="a.png"/></Application></Applications></Package>`

describe('parse do MicrosoftGame.config', () => {
  it('lê identidade, nome (com entidades) e o exe certo', () => {
    const c = parseMicrosoftGameConfig(CONFIG)
    expect(c.identidade).toBe('Microsoft.MinecraftUWP')
    expect(c.nome).toBe('Minecraft for Windows & Cia')
    expect(c.exe).toBe('Minecraft.Windows.exe')
  })

  it('ignora nome ms-resource', () => {
    const c = parseMicrosoftGameConfig('<Game><ShellVisuals DefaultDisplayName="ms-resource:Nome"/></Game>')
    expect(c.nome).toBeUndefined()
    expect(ehMsResource('ms-resource:x')).toBe(true)
    expect(ehMsResource('Roblox')).toBe(false)
  })
})

describe('parse do AppxManifest', () => {
  it('pega o Id da Application e ignora ms-resource', () => {
    const m = parseAppxManifest(MANIFESTO)
    expect(m.appId).toBe('App')
    expect(m.identidade).toBe('X.Jogo')
    expect(m.nome).toBeUndefined()
  })

  it('usa DisplayName literal', () => {
    const m = parseAppxManifest('<Package><Applications><Application Id="Game"><uap:VisualElements DisplayName="Roblox"/></Application></Applications></Package>')
    expect(m.appId).toBe('Game')
    expect(m.nome).toBe('Roblox')
  })
})

describe('PackageFamilyName', () => {
  it('calcula o PublisherId da Microsoft (8wekyb3d8bbwe)', () => {
    expect(publisherId('CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US')).toBe('8wekyb3d8bbwe')
    expect(familyName('Microsoft.MinecraftUWP', 'CN=Microsoft Corporation, O=Microsoft Corporation, L=Redmond, S=Washington, C=US')).toBe(
      'Microsoft.MinecraftUWP_8wekyb3d8bbwe'
    )
  })
})

describe('detectorXbox (integração real, só leitura)', () => {
  it('acha Minecraft e Roblox, sem GameSave nem apps comuns', async () => {
    const jogos = await detectorXbox.detectar()
    console.log('xbox:', jogos.map((j) => `${j.nome} [${j.idNaLoja}]`).join(' | '))
    for (const j of jogos) {
      expect(j.loja).toBe('xbox')
      expect(j.id).toBe(`xbox:${j.idNaLoja}`)
      expect(j.nome.length).toBeGreaterThan(0)
    }
    const nomes = jogos.map((j) => j.nome.toLowerCase())
    expect(nomes.some((n) => n.includes('minecraft'))).toBe(true)
    expect(nomes.some((n) => n.includes('roblox'))).toBe(true)
    expect(nomes.some((n) => n.includes('gamesave'))).toBe(false)
    expect(nomes.some((n) => /calculator|calculadora|notepad|photos|whatsapp/.test(n))).toBe(false)
    const roblox = jogos.find((j) => /roblox/i.test(j.nome))!
    expect(roblox.lancar?.tipo).toBe('aumid')
    if (roblox.lancar?.tipo === 'aumid') expect(roblox.lancar.aumid).toMatch(/^ROBLOXCorporation\.RobloxGDK_\w+!Game$/)
  }, 60_000)
})
