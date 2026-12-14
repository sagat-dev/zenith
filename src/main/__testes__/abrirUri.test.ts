import { beforeEach, describe, expect, it, vi } from 'vitest'
import { EventEmitter } from 'events'

const abrirExterno = vi.fn()
const spawnMock = vi.fn()
vi.mock('electron', () => ({ shell: { openExternal: (...a: unknown[]) => abrirExterno(...a) }, app: { getPath: () => '.' } }))
vi.mock('child_process', () => ({ spawn: (...a: unknown[]) => spawnMock(...a) }))
vi.mock('../log', () => ({ registrar: vi.fn() }))

import { abrirUri, uriSegura } from '../abrirUri'

const filho = (codigo: number | Error) => {
  const p = new EventEmitter()
  setTimeout(() => (codigo instanceof Error ? p.emit('error', codigo) : p.emit('close', codigo)), 0)
  return p
}
const URI = 'msxbox://game/?productId=C3BGK0R0KP38'

beforeEach(() => {
  abrirExterno.mockReset()
  spawnMock.mockReset()
})

describe('abrirUri', () => {
  it('http(s) usa só o openExternal', async () => {
    abrirExterno.mockResolvedValue(undefined)
    await abrirUri('https://exemplo.com/?a=1&b=2')
    expect(abrirExterno).toHaveBeenCalledWith('https://exemplo.com/?a=1&b=2')
    expect(spawnMock).not.toHaveBeenCalled()
  })
  it('protocolo de app: principal = openExternal com activate', async () => {
    abrirExterno.mockResolvedValue(undefined)
    await abrirUri(URI)
    expect(abrirExterno).toHaveBeenCalledWith(URI, { activate: true })
    expect(spawnMock).not.toHaveBeenCalled()
  })
  it('se o principal falhar, tenta rundll32 sem shell', async () => {
    abrirExterno.mockRejectedValue(new Error('falhou'))
    spawnMock.mockImplementation(() => filho(0))
    await abrirUri(URI)
    expect(spawnMock).toHaveBeenCalledTimes(1)
    expect(spawnMock.mock.calls[0][0]).toBe('rundll32.exe')
    expect(spawnMock.mock.calls[0][1]).toEqual(['url.dll,FileProtocolHandler', URI])
  })
  it('se o rundll32 também falhar, tenta o PowerShell; se tudo falhar, lança', async () => {
    abrirExterno.mockRejectedValue(new Error('um'))
    spawnMock.mockImplementationOnce(() => filho(new Error('dois'))).mockImplementationOnce(() => filho(1))
    await expect(abrirUri(URI)).rejects.toThrow(/código 1/)
    expect(spawnMock.mock.calls[1][0]).toBe('powershell.exe')
    expect(spawnMock.mock.calls[1][1].join(' ')).toContain('Start-Process -FilePath $env:ZENITH_URI')
    expect(spawnMock.mock.calls[1][1].join(' ')).not.toContain(URI) // a URI não é interpolada no comando
    expect(spawnMock.mock.calls[1][2].env.ZENITH_URI).toBe(URI)
  })
  it('recusa links perigosos', async () => {
    expect(uriSegura("msxbox://x'; calc")).toBe(false)
    expect(uriSegura('sem esquema')).toBe(false)
  })

  it('só aceita esquemas da lista permitida', () => {
    for (const ok of ['steam://rungameid/1', 'com.epicgames.launcher://apps/a%3Ab%3Ac?action=launch&silent=true', 'goggalaxy://openGameView/1', 'msxbox://game/?productId=ABC', 'ms-windows-store://pdp/?PFN=x', 'uplay://launch/1', 'origin2://game/launch?offerIds=1', 'https://gog.com/account']) {
      expect(uriSegura(ok), ok).toBe(true)
    }
    for (const ruim of ['file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'ms-msdt:/id', 'search-ms:query=x', 'vbscript:x', 'zarte://app/1']) {
      expect(uriSegura(ruim), ruim).toBe(false)
    }
  })

  it('recusa aspas tipográficas e crase', async () => {
    for (const c of ['\u2018', '\u2019', '\u201A', '\u201B', '`']) expect(uriSegura(`steam://rungameid/1${c}; calc`)).toBe(false)
    await expect(abrirUri('msxbox://a b')).rejects.toThrow()
    expect(abrirExterno).not.toHaveBeenCalled()
  })
})
