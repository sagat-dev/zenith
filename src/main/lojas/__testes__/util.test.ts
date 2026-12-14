import { describe, expect, it } from 'vitest'
import { ErroFonte, falhaDeProcesso, lerRegistro } from '../util'

describe('util dos detectores', () => {
  it('chave inexistente = mapa vazio (não é falha da fonte)', async () => {
    const r = await lerRegistro('HKCU\\Software\\ZenithChaveQueNaoExiste12345')
    expect(r.size).toBe(0)
  })
  it('timeout/ENOENT/maxBuffer contam como falha da fonte; código 1 não', () => {
    expect(falhaDeProcesso({ killed: true })).toBe(true)
    expect(falhaDeProcesso({ code: 'ENOENT' })).toBe(true)
    expect(falhaDeProcesso({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' })).toBe(true)
    expect(falhaDeProcesso({ code: 1 })).toBe(false)
    expect(new ErroFonte('x')).toBeInstanceOf(Error)
  })
})
