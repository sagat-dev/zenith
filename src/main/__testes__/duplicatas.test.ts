import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { abrirBanco, ajuste, consultar, executar } from '../banco'
import { acharDuplicatas, chaveNome, mesclarJogos, reconciliarDuplicatas, type LinhaDup } from '../duplicatas'

const L = (id: string, loja: string, nome: string, instalado = 0): LinhaDup => ({ id, loja, id_loja: id.slice(loja.length + 1), nome, instalado })

describe('acharDuplicatas (puro)', () => {
  it('normaliza nomes', () => {
    expect(chaveNome('Red Dead Redemption 2™')).toBe('reddeadredemption2')
    expect(chaveNome('Café: Édition')).toBe('cafeedition')
  })
  it('Epic: a linha instalada (pasta) fica e a da conta (appName) sai', () => {
    const r = acharDuplicatas([L('epic:pasta-rdr2', 'epic', 'Red Dead Redemption 2', 1), L('epic:Heather', 'epic', 'Red Dead Redemption 2™', 0)])
    expect(r).toEqual([{ manter: 'epic:pasta-rdr2', remover: 'epic:Heather' }])
  })
  it('Epic: casa pelo nome da pasta quando o nome difere', () => {
    const r = acharDuplicatas([L('epic:pasta-Hades', 'epic', 'Hades Game Folder', 1), L('epic:abc', 'epic', 'Hades', 0)])
    expect(r).toEqual([{ manter: 'epic:pasta-Hades', remover: 'epic:abc' }])
  })
  it('Xbox: o app instalado (pfn) fica; a linha do histórico (title-) sai', () => {
    const r = acharDuplicatas([L('xbox:title-123', 'xbox', 'Forza Horizon 5', 0), L('xbox:Microsoft.Forza_8wek', 'xbox', 'forza horizon 5', 1)])
    expect(r).toEqual([{ manter: 'xbox:Microsoft.Forza_8wek', remover: 'xbox:title-123' }])
  })
  it('sem instalada, fica a linha real da loja', () => {
    const r = acharDuplicatas([L('epic:pasta-x', 'epic', 'Jogo X', 0), L('epic:AppX', 'epic', 'Jogo X', 0)])
    expect(r).toEqual([{ manter: 'epic:AppX', remover: 'epic:pasta-x' }])
  })
  it('na dúvida (2 candidatos) ou lojas diferentes, não junta', () => {
    expect(acharDuplicatas([L('epic:pasta-a', 'epic', 'Jogo', 1), L('epic:1', 'epic', 'Jogo'), L('epic:2', 'epic', 'Jogo')])).toEqual([])
    expect(acharDuplicatas([L('epic:pasta-a', 'epic', 'Jogo', 1), L('gog:1', 'gog', 'Jogo')])).toEqual([])
    expect(acharDuplicatas([L('epic:A', 'epic', 'Jogo'), L('epic:B', 'epic', 'Jogo')])).toEqual([]) // duas reais não se juntam
  })
})

beforeAll(async () => {
  await abrirBanco(':memory:')
})
beforeEach(() => {
  for (const t of ['jogos', 'sessoes', 'notas', 'conquistas', 'ajustes', 'checklist_steam']) executar(`DELETE FROM ${t}`)
})

function jogo(id: string, loja: string, nome: string, extra: Record<string, unknown> = {}): void {
  const cols = { id, loja, id_loja: id.slice(loja.length + 1), nome, criado_em: 1, ...extra }
  executar(`INSERT INTO jogos (${Object.keys(cols).join(',')}) VALUES (${Object.keys(cols).map(() => '?').join(',')})`, Object.values(cols) as any)
}

describe('mesclarJogos / reconciliarDuplicatas (banco)', () => {
  it('migra sessões, notas, conquistas, status e nota para a linha que fica e apaga a outra', () => {
    jogo('epic:pasta-rdr2', 'epic', 'Red Dead Redemption 2', { instalado: 1, pasta: 'C:\\x' })
    jogo('epic:Heather', 'epic', 'Red Dead Redemption 2', { instalado: 0, possuido: 1, instalar: '{"i":1}', status: 'jogando', nota: 9, capa_url: 'http://c', minutos_loja: 500 })
    executar('INSERT INTO sessoes (jogo_id, inicio, fim) VALUES (?,?,?)', ['epic:Heather', 1000, 900000])
    executar("INSERT INTO notas (jogo_id, criada_em, texto) VALUES ('epic:Heather', 1, 'boa')")
    executar("INSERT INTO conquistas (jogo_id, plataforma, api_nome, nome) VALUES ('epic:Heather', 'manual', 'a', 'A'), ('epic:pasta-rdr2', 'manual', 'a', 'A repetida')")
    expect(reconciliarDuplicatas()).toBe(1)
    const j = consultar<any>('SELECT * FROM jogos')
    expect(j).toHaveLength(1)
    expect(j[0]).toMatchObject({ id: 'epic:pasta-rdr2', instalado: 1, possuido: 1, instalar: '{"i":1}', status: 'jogando', nota: 9, capa_url: 'http://c', minutos_loja: 500 })
    expect(consultar('SELECT * FROM sessoes').map((s: any) => s.jogo_id)).toEqual(['epic:pasta-rdr2'])
    expect(consultar('SELECT * FROM notas').map((s: any) => s.jogo_id)).toEqual(['epic:pasta-rdr2'])
    expect(consultar('SELECT * FROM conquistas')).toHaveLength(1) // a repetida não vira duplicata
    expect(reconciliarDuplicatas()).toBe(0) // idempotente
  })
  it('Xbox: o titleId da conta passa para a linha instalada', () => {
    jogo('xbox:Forza_8wek', 'xbox', 'Forza', { instalado: 1 })
    jogo('xbox:title-77', 'xbox', 'Forza', { instalado: 0, possuido: 1 })
    executar("INSERT INTO ajustes VALUES ('xbox:titleid:xbox:title-77', '77'), ('xbox:remoto:xbox:title-77', '{}')")
    mesclarJogos('xbox:Forza_8wek', 'xbox:title-77')
    expect(ajuste('xbox:titleid:xbox:Forza_8wek')).toBe('77')
    expect(ajuste('xbox:remoto:xbox:Forza_8wek')).toBe('{}')
    expect(ajuste('xbox:titleid:xbox:title-77')).toBeNull()
    expect(consultar('SELECT id FROM jogos')).toEqual([{ id: 'xbox:Forza_8wek' }])
  })
})
