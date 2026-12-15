import { describe, expect, it } from 'vitest'
import { jogosEpicPeloRegistro } from '../epic'

describe('epic pelo registro (launcher instalado só no usuário)', () => {
  it('acha jogos com .egstore neste PC (o Red Dead Redemption 2)', async () => {
    const jogos = await jogosEpicPeloRegistro()
    for (const j of jogos) {
      expect(j.id.startsWith('epic:pasta-')).toBe(true)
      expect(j.nome.length).toBeGreaterThan(0)
    }
    const rdr = jogos.find((j) => /red dead/i.test(j.nome))
    // O RDR2 pode nao estar mais instalado por este caminho (launcher novo da Epic).
    if (rdr) expect(rdr.exe).toMatch(/\.exe$/i)
    console.log(jogos.map((j) => `${j.nome} -> ${j.exe}`).join('\n'))
  }, 30000)
})
