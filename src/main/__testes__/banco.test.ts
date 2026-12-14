import { afterEach, describe, expect, it, vi } from 'vitest'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'

let pasta = ''
afterEach(() => {
  vi.resetModules()
  if (pasta) rmSync(pasta, { recursive: true, force: true })
  pasta = ''
})

async function carregar() {
  vi.resetModules()
  return import('../banco')
}

describe('banco em arquivo', () => {
  it('guarda zenith.db.bak a cada abertura boa e restaura quando o principal corrompe', async () => {
    pasta = mkdtempSync(join(tmpdir(), 'zenith-banco-'))
    const caminho = join(pasta, 'zenith.db')
    let b = await carregar()
    await b.abrirBanco(caminho)
    b.definirAjuste('marca', 'v1')
    expect(b.salvarJa()).toBe(true)
    // 2ª abertura: o .bak passa a ser a última versão boa
    b = await carregar()
    await b.abrirBanco(caminho)
    expect(existsSync(caminho + '.bak')).toBe(true)
    expect(b.ajuste('marca')).toBe('v1')
    // corrompe o principal
    b = await carregar()
    writeFileSync(caminho, Buffer.from('isto não é um banco sqlite, nem de longe'))
    await b.abrirBanco(caminho)
    expect(b.ajuste('marca')).toBe('v1') // veio do .bak
    expect(readFileSync(caminho).subarray(0, 15).toString()).toBe('SQLite format 3') // principal regravado
  })

  it('sem .bak e arquivo ruim: lança, sem apagar o arquivo', async () => {
    pasta = mkdtempSync(join(tmpdir(), 'zenith-banco-'))
    const caminho = join(pasta, 'zenith.db')
    writeFileSync(caminho, Buffer.from('lixo lixo lixo lixo lixo lixo'))
    const b = await carregar()
    await expect(b.abrirBanco(caminho)).rejects.toThrow()
    expect(readFileSync(caminho).toString()).toContain('lixo')
  })
})

describe('executar / executarSemSalvar / RETURNING', () => {
  it('conta linhas mudadas e devolve o id do INSERT ... RETURNING', async () => {
    const b = await carregar()
    await b.abrirBanco(':memory:')
    expect(b.inserirRetornandoId('INSERT INTO sessoes (jogo_id, inicio) VALUES (?, ?) RETURNING id', ['x', 1])).toBe(1)
    expect(b.inserirRetornandoId('INSERT INTO sessoes (jogo_id, inicio) VALUES (?, ?) RETURNING id', ['x', 2])).toBe(2)
    expect(b.executar('UPDATE sessoes SET fim = ? WHERE id = 1', [5])).toBe(1)
    expect(b.executar('UPDATE sessoes SET fim = ? WHERE id = 99', [5])).toBe(0)
    expect(b.executarSemSalvar('UPDATE sessoes SET fim = 7 WHERE id = 2')).toBe(1)
  })
  it('apagarJogos limpa sessões, notas e conquistas órfãs', async () => {
    const b = await carregar()
    await b.abrirBanco(':memory:')
    b.executar("INSERT INTO jogos (id, loja, id_loja, nome, criado_em) VALUES ('a','steam','a','A',1)")
    b.executar("INSERT INTO sessoes (jogo_id, inicio) VALUES ('a', 1)")
    b.executar("INSERT INTO notas (jogo_id, criada_em, texto) VALUES ('a', 1, 't')")
    b.executar("INSERT INTO conquistas (jogo_id, plataforma, api_nome, nome) VALUES ('a','steam','x','X')")
    b.apagarJogos(['a'])
    for (const t of ['jogos', 'sessoes', 'notas', 'conquistas']) expect(b.consultar(`SELECT * FROM ${t}`)).toHaveLength(0)
  })
})
