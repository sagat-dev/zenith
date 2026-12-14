// ADLX (AMD): índices das vtables em C, conferidos nos headers do SDK 2.0 (GPUOpen-LibrariesAndSDKs/ADLX, MIT).
// Cada interface é `struct { const Vtbl* pVtbl }`; o índice é a posição do método na vtable (cada slot = 8 bytes no x64).
// Atenção: IADLXSystem NÃO herda de IADLXInterface (QueryInterface é o 3º slot, depois de GetHybridGraphicsType e GetGPUs).

export const DLL_ADLX = 'amdadlx64.dll'

// ADLX_FULL_VERSION = (major<<48)|(minor<<32)|(release<<16)|build  (ADLXVersion.h: 2.0.0.125)
export const ADLX_VERSAO = (2n << 48n) | (0n << 32n) | (0n << 16n) | 125n

export const ADLX_OK = 0
export const ADLX_ALREADY_ENABLED = 1
export const ADLX_ALREADY_INITIALIZED = 2
export const ADLX_BAD_VER = 5
export const adlxSucesso = (r: number): boolean => r === ADLX_OK || r === ADLX_ALREADY_ENABLED || r === ADLX_ALREADY_INITIALIZED

export const TAMANHO_SLOT = 8

/** Herdados de IADLXInterface (quase todas as interfaces). */
export const BASE = { Acquire: 0, Release: 1, QueryInterface: 2 } as const

export const SISTEMA = { GetGPUs: 1, GetPerformanceMonitoringServices: 9, TotalSystemRAM: 10 } as const
export const LISTA = { Size: 3, At: 7, At_GPUList: 11 } as const
export const GPU = { Name: 7, TotalVRAM: 11 } as const
export const SERVICOS_DESEMPENHO = {
  SetSamplingInterval: 4, StartPerformanceMetricsTracking: 11, StopPerformanceMetricsTracking: 12,
  GetCurrentGPUMetrics: 18, GetCurrentSystemMetrics: 19, GetCurrentFPS: 20
} as const
export const METRICAS_GPU = {
  TimeStamp: 3, GPUUsage: 4, GPUClockSpeed: 5, GPUTemperature: 7, GPUHotspotTemperature: 8, GPUPower: 9, GPUVRAM: 12
} as const
export const METRICAS_SISTEMA = { TimeStamp: 3, CPUUsage: 4, SystemRAM: 5 } as const
export const FPS = { TimeStamp: 3, FPS: 4 } as const

export const deslocamento = (indice: number): number => indice * TAMANHO_SLOT

const MENSAGENS: Record<number, string> = {
  3: 'o driver recusou a chamada',
  4: 'argumento inválido',
  5: 'o driver da AMD é de uma versão diferente da esperada',
  8: 'não consegui iniciar o ADL do driver',
  9: 'nada encontrado',
  12: 'este driver/placa não oferece essa leitura',
  14: 'a placa está inativa'
}
export function textoErroAdlx(r: number): string {
  return `ADLX código ${r}${MENSAGENS[r] ? ` (${MENSAGENS[r]})` : ''}`
}
