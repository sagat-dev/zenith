import { describe, expect, it } from 'vitest'
import { lerInstalacoesV2, nomeDaPasta } from '../epic'
import { acharDuplicatas } from '../../duplicatas'
import { uriSegura } from '../../abrirUri'

const DIARIO = [
  '{"version":1,"entries":4}',
  '{"installationId":"A","complete":false,"dir":"C:\\\\Program Files\\\\Epic Games\\\\DeadIsland2","artifactId":"Crow","launchExecutable":"DeadIsland.exe"}',
  '{"installationId":"A","deleted":true}',
  '{"installationId":"B","complete":false,"dir":"C:\\\\Users\\\\x\\\\Epic Games\\\\RedDeadRedemption2","artifactId":"Heather","launchExecutable":"PlayRDR2.exe"}',
  '{"installationId":"B","complete":true,"dir":"C:\\\\Users\\\\x\\\\Epic Games\\\\RedDeadRedemption2","artifactId":"Heather","launchExecutable":"PlayRDR2.exe"}'
].join('\n')

describe('launcher novo da Epic (installations.jsonl)', () => {
  it('a última linha de cada instalação vale; apagadas e incompletas saem', () => {
    expect(lerInstalacoesV2(DIARIO)).toEqual([{ dir: 'C:\\Users\\x\\Epic Games\\RedDeadRedemption2', appName: 'Heather', exe: 'PlayRDR2.exe' }])
  })
  it('nome pela pasta', () => {
    expect(nomeDaPasta('RedDeadRedemption2')).toBe('Red Dead Redemption 2')
    expect(nomeDaPasta('DeadIsland2')).toBe('Dead Island 2')
  })
  it('a linha antiga epic:pasta-* se junta com epic:Heather', () => {
    const d = acharDuplicatas([
      { id: 'epic:pasta-reddeadredemption2', loja: 'epic', id_loja: 'pasta-reddeadredemption2', nome: 'Red Dead Redemption 2', instalado: 0 },
      { id: 'epic:Heather', loja: 'epic', id_loja: 'Heather', nome: 'Red Dead Redemption 2', instalado: 1 }
    ] as never)
    expect(d).toEqual([{ manter: 'epic:Heather', remover: 'epic:pasta-reddeadredemption2' }])
  })
  it('o link de jogar passa na trava de segurança', () => {
    expect(uriSegura('com.epicgames.launcher://apps/Heather?action=launch&silent=true')).toBe(true)
  })
})
