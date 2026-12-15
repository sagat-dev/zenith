import { describe, expect, it, vi } from 'vitest'
vi.mock('electron', () => ({ app: { getPath: () => '' } }))
import { extrairSha256, hashConfere } from '../ffmpeg'

const H = 'a'.repeat(63) + 'B'

describe('conferência do hash do ffmpeg', () => {
  it('extrai o hash do .sha256', () => {
    expect(extrairSha256(H)).toBe(H.toLowerCase())
    expect(extrairSha256(`${H}  ffmpeg-release-essentials.zip\n`)).toBe(H.toLowerCase())
    expect(extrairSha256('<html>erro</html>')).toBeNull()
  })
  it('compara sem diferenciar maiúsculas e recusa vazio', () => {
    expect(hashConfere(H.toLowerCase(), H)).toBe(true)
    expect(hashConfere('0'.repeat(64), H)).toBe(false)
    expect(hashConfere(H, null)).toBe(false)
  })
})
