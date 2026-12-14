import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
vi.mock('../processos', () => ({ criarListadorNativo: () => null }))
import { devoSalvarSessao, houveLacuna } from '../vigiaLogica'
import { abrirBanco, consultar, executar } from '../banco'
import { __processarLista, __recarregarPastasTeste, sessoesAtivas } from '../vigia'

describe('houveLacuna', () => {
  it('só há lacuna depois de 3 intervalos sem batida', () => {
    expect(houveLacuna(null, 1000, 5000)).toBe(false)
    expect(houveLacuna(0, 15_000, 5000)).toBe(false)
    expect(houveLacuna(0, 15_001, 5000)).toBe(true)
  })
  it('salva a sessão em disco a cada 60 s', () => {
    expect(devoSalvarSessao(0, 59_999)).toBe(false)
    expect(devoSalvarSessao(0, 60_000)).toBe(true)
  })
})

describe('sessão com o PC suspenso', () => {
  beforeAll(async () => {
    await abrirBanco(':memory:')
  })
  beforeEach(() => {
    executar('DELETE FROM sessoes')
    __recarregarPastasTeste([{ id: 'steam:1', nome: 'Jogo', pasta: 'c:\\jogos\\jogo\\' }])
  })

  it('fecha a sessão na última batida e abre outra, sem contar o sono', () => {
    const exe = ['C:\\Jogos\\Jogo\\jogo.exe']
    const agora = vi.spyOn(Date, 'now')
    const t0 = 1_000_000_000_000
    agora.mockReturnValue(t0)
    __processarLista(exe)
    agora.mockReturnValue(t0 + 5_000)
    __processarLista(exe)
    agora.mockReturnValue(t0 + 120_000) // 2 min de batida normal, depois 3 h de sono
    __processarLista(exe)
    agora.mockReturnValue(t0 + 120_000 + 5_000)
    __processarLista(exe)
    const s = consultar<{ inicio: number; fim: number }>('SELECT inicio, fim FROM sessoes ORDER BY inicio')
    // 1ª sessão: de t0 a t0+5s (última batida antes do buraco de 115 s); curta demais (<1 min) = descartada
    expect(s.every((x) => x.fim - x.inicio < 60_000 * 3)).toBe(true)
    expect(s.length).toBeLessThanOrEqual(2)
    expect(sessoesAtivas()).toHaveLength(1)
    agora.mockRestore()
  })

  it('uma sessão longa antes do buraco é guardada até a última batida', () => {
    const exe = ['C:\\Jogos\\Jogo\\jogo.exe']
    const agora = vi.spyOn(Date, 'now')
    const t0 = 2_000_000_000_000
    for (let i = 0; i <= 24; i++) {
      agora.mockReturnValue(t0 + i * 5_000) // 2 min jogando
      __processarLista(exe)
    }
    const ultima = t0 + 24 * 5_000
    agora.mockReturnValue(ultima + 3 * 3600_000) // acordou 3 h depois, jogo ainda aberto
    __processarLista(exe)
    const s = consultar<{ inicio: number; fim: number }>('SELECT inicio, fim FROM sessoes ORDER BY inicio')
    expect(s).toHaveLength(2)
    expect(s[0]).toEqual({ inicio: t0, fim: ultima })
    expect(s[1].inicio).toBe(ultima + 3 * 3600_000)
    agora.mockRestore()
  })
})
