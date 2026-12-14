import { describe, expect, it } from 'vitest'
import { CANTOS, SEM_DADOS, corFps, eCanto, lerLinhaHelper, linhasHud, posicaoHud, textoFps } from '../../compartilhado/fps'
import * as A from '../fps/adlx'
import { ATALHOS_PADRAO, NOMES_ATALHOS, validarDuplicado } from '../../compartilhado/atalhos'

describe('cores e texto do FPS', () => {
  it('faixas', () => {
    expect(corFps(144)).toBe('#4ade80')
    expect(corFps(60)).toBe('#4ade80')
    expect(corFps(59)).toBe('#facc15')
    expect(corFps(30)).toBe('#facc15')
    expect(corFps(29)).toBe('#f87171')
  })
  it('sem valor = cinza e traço', () => {
    expect(corFps(null)).toBe('#8b93a1')
    expect(corFps(0)).toBe('#8b93a1')
    expect(textoFps(null)).toBe('—')
    expect(textoFps(0)).toBe('—')
    expect(textoFps(143.6)).toBe('144')
  })
})

describe('linhasHud', () => {
  it('formata como no HUD', () => {
    const l = linhasHud({ ...SEM_DADOS, gpuUso: 87, gpuTemp: 64, vram: 6348.8, cpuUso: 23.4, ram: 9318 })
    expect(l).toEqual(['GPU 87% · 64 °C', 'VRAM 6,2 GB', 'CPU 23%', 'RAM 9,1 GB'])
  })
  it('esconde o que é null', () => {
    expect(linhasHud(SEM_DADOS)).toEqual([])
    expect(linhasHud({ ...SEM_DADOS, gpuUso: 5 })).toEqual(['GPU 5%'])
  })
})

describe('lerLinhaHelper', () => {
  it('pronto, erro e dados', () => {
    expect(lerLinhaHelper('{"pronto":true,"gpu":"AMD Radeon RX 9060 XT"}')).toEqual({ tipo: 'pronto', gpu: 'AMD Radeon RX 9060 XT' })
    expect(lerLinhaHelper('{"erro":"sem placa"}')).toEqual({ tipo: 'erro', erro: 'sem placa' })
    expect(lerLinhaHelper('{"fps":null,"gpuUso":1,"gpuTemp":52.5,"gpuHotspot":54,"vram":1534,"cpuUso":2,"ram":11900}\r')).toEqual({
      tipo: 'dados', dados: { fps: null, gpuUso: 1, gpuTemp: 52.5, gpuHotspot: 54, vram: 1534, cpuUso: 2, ram: 11900 }
    })
  })
  it('ignora lixo e troca não-números por null', () => {
    expect(lerLinhaHelper('')).toBeNull()
    expect(lerLinhaHelper('aviso do driver')).toBeNull()
    expect(lerLinhaHelper('{quebrado')).toBeNull()
    expect(lerLinhaHelper('{"outra":1}')).toBeNull()
    expect(lerLinhaHelper('{"fps":"x","gpuUso":null}')).toMatchObject({ tipo: 'dados', dados: { fps: null, gpuUso: null } })
  })
})

describe('posição do HUD', () => {
  const tela = { x: 1920, y: 0, width: 1920, height: 1080 } // segundo monitor
  it('cantos', () => {
    expect(posicaoHud('se', tela, 100, 50, 10)).toEqual({ x: 1930, y: 10 })
    expect(posicaoHud('sd', tela, 100, 50, 10)).toEqual({ x: 3730, y: 10 })
    expect(posicaoHud('ie', tela, 100, 50, 10)).toEqual({ x: 1930, y: 1020 })
    expect(posicaoHud('id', tela, 100, 50, 10)).toEqual({ x: 3730, y: 1020 })
  })
  it('cantos válidos', () => {
    expect(CANTOS.map((c) => c.id).every(eCanto)).toBe(true)
    expect(eCanto('xx')).toBe(false)
  })
})

describe('atalho do FPS', () => {
  it('padrão Shift+F2, sem conflito com os outros', () => {
    expect(ATALHOS_PADRAO.fps).toBe('Shift+F2')
    expect(NOMES_ATALHOS.fps).toMatch(/FPS/)
    expect(validarDuplicado('fps', 'Shift+F2', ATALHOS_PADRAO)).toBeNull()
    expect(validarDuplicado('print', 'Shift+F2', ATALHOS_PADRAO)).toMatch(/já está/)
  })
})

describe('ADLX: offsets das vtables (headers SDK 2.0)', () => {
  it('slots de 8 bytes a partir dos herdados de IADLXInterface', () => {
    expect(A.deslocamento(A.BASE.Release)).toBe(8)
    expect(A.SISTEMA.GetPerformanceMonitoringServices).toBe(9) // IADLXSystem não herda: QueryInterface é o slot 2
    expect(A.SERVICOS_DESEMPENHO.GetCurrentFPS).toBe(A.SERVICOS_DESEMPENHO.GetCurrentSystemMetrics + 1)
    expect(A.METRICAS_GPU.GPUUsage).toBe(4)
    expect(A.METRICAS_GPU.GPUVRAM).toBe(12)
    expect(A.FPS.FPS).toBe(4)
    expect(A.deslocamento(A.LISTA.At_GPUList)).toBe(88)
  })
  it('versão 2.0.0.125 e códigos de sucesso', () => {
    expect(A.ADLX_VERSAO).toBe(0x0002_0000_0000_007dn)
    expect([0, 1, 2].every(A.adlxSucesso)).toBe(true)
    expect(A.adlxSucesso(5)).toBe(false)
    expect(A.textoErroAdlx(12)).toMatch(/não oferece/)
  })
})
