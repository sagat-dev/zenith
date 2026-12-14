// Helper do contador de FPS: roda como processo filho (electron.exe com ELECTRON_RUN_AS_NODE=1), sem importar o Electron.
// Lê o ADLX da AMD (amdadlx64.dll, que o driver já instala) e imprime uma linha JSON por intervalo no stdout.
// Se o driver travar ou der crash, só este processo morre. Saída:
//   {"pronto":true,"gpu":"AMD Radeon ..."}   uma vez
//   {"erro":"..."}                            e o processo termina
//   {"fps":..,"gpuUso":..,"gpuTemp":..,"gpuHotspot":..,"vram":..,"cpuUso":..,"ram":..}   a cada intervalo (null = sem suporte)
// Uso: helper.js [--intervalo <ms>] [--segundos <n>] (--segundos só para teste manual: sai depois de n segundos).
import { existsSync } from 'fs'
import { cpus } from 'os'
import { join } from 'path'
import koffi from 'koffi'
import * as A from './adlx'

function arg(nome: string): string | undefined {
  const i = process.argv.indexOf(nome)
  return i >= 0 ? process.argv[i + 1] : undefined
}

function escrever(o: object): void {
  process.stdout.write(JSON.stringify(o) + '\n')
}

function sair(codigo: number): never {
  setTimeout(() => process.exit(codigo), 300)
  return undefined as never
}

function falhar(erro: string): never {
  process.stdout.write(JSON.stringify({ erro }) + '\n', () => process.exit(1))
  setTimeout(() => process.exit(1), 1500)
  return undefined as never
}

// ---- chamadas por vtable
const protos = new Map<string, unknown>()
let contaProto = 0
function proto(assinatura: string): unknown {
  let p = protos.get(assinatura)
  if (!p) {
    p = koffi.proto(`int __stdcall adlx_p${contaProto++}(${assinatura})`)
    protos.set(assinatura, p)
  }
  return p
}

type Ptr = unknown
/** Chama o método `indice` do objeto COM-like `obj` (primeiro argumento = o próprio objeto). */
// As funções decodificadas ficam em cache pelo endereço: decodificar a cada leitura (2x por segundo)
// criava funções nativas novas e a memória do helper crescia sem parar.
const funcoes = new Map<string, (...a: unknown[]) => number>()
function chamar(obj: Ptr, indice: number, extras: string[], ...args: unknown[]): number {
  const vtbl = koffi.decode(obj, 'void *') as Ptr
  const fp = koffi.decode(vtbl, A.deslocamento(indice), 'void *') as Ptr
  const assinatura = ['void *', ...extras].join(', ')
  const chave = `${koffi.address(fp as never)}|${assinatura}`
  let f = funcoes.get(chave)
  if (!f) {
    f = koffi.decode(fp, proto(assinatura) as never) as (...a: unknown[]) => number
    funcoes.set(chave, f)
  }
  return f(obj, ...args)
}

function liberar(obj: Ptr | null): void {
  if (!obj) return
  try { chamar(obj, A.BASE.Release, []) } catch { /* ignora */ }
}

/** Método com saída `T*` (double/int) — devolve o valor, ou null se o driver não suportar. */
function lerDouble(obj: Ptr, indice: number): number | null {
  const o = [0]
  const r = chamar(obj, indice, ['_Out_ double *'], o)
  return A.adlxSucesso(r) && Number.isFinite(o[0]) ? o[0] : null
}
function lerInt(obj: Ptr, indice: number): number | null {
  const o = [0]
  const r = chamar(obj, indice, ['_Out_ int *'], o)
  return A.adlxSucesso(r) ? o[0] : null
}
/** Método que devolve uma interface (`T**`). */
function obterInterface(obj: Ptr, indice: number, ...antes: { tipo: string; valor: unknown }[]): { r: number; ptr: Ptr | null } {
  const saida: Ptr[] = [null]
  const r = chamar(obj, indice, [...antes.map((a) => a.tipo), '_Out_ void **'], ...antes.map((a) => a.valor), saida)
  return { r, ptr: A.adlxSucesso(r) ? saida[0] : null }
}

// O CPUUsage do ADLX oscila entre 0 e 100 neste driver; o uso de CPU sai do próprio sistema (diferença de ticks entre leituras).
let cpuAntes = cpus()
function usoCpu(): number | null {
  const agora = cpus()
  let total = 0, ocioso = 0
  agora.forEach((c, i) => {
    const a = cpuAntes[i]?.times
    if (!a) return
    const t = c.times
    total += t.user + t.nice + t.sys + t.idle + t.irq - (a.user + a.nice + a.sys + a.idle + a.irq)
    ocioso += t.idle - a.idle
  })
  cpuAntes = agora
  return total > 0 ? Math.max(0, Math.min(100, (1 - ocioso / total) * 100)) : null
}

const dormir = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms))

async function principal(): Promise<void> {
  const intervalo = Math.max(100, Number(arg('--intervalo')) || 500)
  const segundos = Number(arg('--segundos')) || 0
  const dll = join(process.env.SystemRoot || 'C:\\Windows', 'System32', A.DLL_ADLX)
  if (!existsSync(dll)) return falhar('Não achei o driver da AMD (amdadlx64.dll). O contador de FPS precisa de uma placa AMD com o driver instalado.')

  let lib: ReturnType<typeof koffi.load>
  try { lib = koffi.load(dll) } catch (e) { return falhar('Não consegui carregar o driver da AMD: ' + (e as Error).message) }

  const iniciar = (nome: string): ((v: bigint, o: unknown[]) => number) | null => {
    try { return lib.func(`int __stdcall ${nome}(uint64_t versao, _Out_ void **sistema)`) as never } catch { return null }
  }
  const saidaSistema: Ptr[] = [null]
  let r = -1
  const normal = iniciar('ADLXInitialize')
  if (!normal) return falhar('O driver da AMD não traz o ADLX (driver antigo?).')
  r = normal(A.ADLX_VERSAO, saidaSistema)
  if (r === A.ADLX_BAD_VER) {
    const incompat = iniciar('ADLXInitializeWithIncompatibleDriver')
    if (incompat) r = incompat(A.ADLX_VERSAO, saidaSistema)
  }
  if (!A.adlxSucesso(r) || !saidaSistema[0]) return falhar(`Não achei uma placa AMD compatível (${A.textoErroAdlx(r)}).`)
  const sistema = saidaSistema[0]

  // GPU: usa a primeira da lista
  const lista = obterInterface(sistema, A.SISTEMA.GetGPUs)
  if (!lista.ptr) return falhar(`Não consegui listar as placas (${A.textoErroAdlx(lista.r)}).`)
  const tamanho = chamar(lista.ptr, A.LISTA.Size, []) as unknown as number
  if (!(tamanho > 0)) return falhar('O driver da AMD não encontrou nenhuma placa.')
  const g = obterInterface(lista.ptr, A.LISTA.At_GPUList, { tipo: 'uint32_t', valor: 0 })
  if (!g.ptr) return falhar(`Não consegui abrir a placa (${A.textoErroAdlx(g.r)}).`)
  const gpu = g.ptr

  let nome = ''
  try {
    const o: Ptr[] = [null]
    if (A.adlxSucesso(chamar(gpu, A.GPU.Name, ['_Out_ void **'], o)) && o[0]) nome = koffi.decode(o[0], 'char', 256 as never) as unknown as string
  } catch { /* nome é só informativo */ }
  if (typeof nome !== 'string') nome = ''

  const sv = obterInterface(sistema, A.SISTEMA.GetPerformanceMonitoringServices)
  if (!sv.ptr) return falhar(`Esta placa não oferece o monitor de desempenho (${A.textoErroAdlx(sv.r)}).`)
  const servicos = sv.ptr
  try { chamar(servicos, A.SERVICOS_DESEMPENHO.SetSamplingInterval, ['int'], Math.min(intervalo, 500)) } catch { /* padrão */ }
  const rt = chamar(servicos, A.SERVICOS_DESEMPENHO.StartPerformanceMetricsTracking, [])
  if (!A.adlxSucesso(rt)) return falhar(`Não consegui ligar o monitor de desempenho (${A.textoErroAdlx(rt)}).`)

  escrever({ pronto: true, gpu: nome })
  const fim = segundos ? Date.now() + segundos * 1000 : Infinity
  // Se o pipe do pai fechar, sai (o Zenith morreu).
  process.stdout.on('error', () => process.exit(0))
  process.stdin.on('end', () => process.exit(0))
  process.stdin.resume()

  const SD = A.SERVICOS_DESEMPENHO
  while (Date.now() < fim) {
    const d = { fps: null as number | null, gpuUso: null as number | null, gpuTemp: null as number | null, gpuHotspot: null as number | null, vram: null as number | null, cpuUso: null as number | null, ram: null as number | null }
    try {
      const f = obterInterface(servicos, SD.GetCurrentFPS)
      if (f.ptr) { const v = lerInt(f.ptr, A.FPS.FPS); d.fps = v != null && v > 0 ? v : null; liberar(f.ptr) }
      const m = obterInterface(servicos, SD.GetCurrentGPUMetrics, { tipo: 'void *', valor: gpu })
      if (m.ptr) {
        d.gpuUso = lerDouble(m.ptr, A.METRICAS_GPU.GPUUsage)
        d.gpuTemp = lerDouble(m.ptr, A.METRICAS_GPU.GPUTemperature)
        d.gpuHotspot = lerDouble(m.ptr, A.METRICAS_GPU.GPUHotspotTemperature)
        d.vram = lerInt(m.ptr, A.METRICAS_GPU.GPUVRAM)
        liberar(m.ptr)
      }
      const s = obterInterface(servicos, SD.GetCurrentSystemMetrics)
      if (s.ptr) {
        d.ram = lerInt(s.ptr, A.METRICAS_SISTEMA.SystemRAM)
        liberar(s.ptr)
      }
    } catch (e) {
      return falhar('Falha lendo o driver da AMD: ' + (e as Error).message)
    }
    d.cpuUso = usoCpu()
    escrever(d)
    await dormir(intervalo)
  }
  try { chamar(servicos, SD.StopPerformanceMetricsTracking, []) } catch { /* ignora */ }
  liberar(servicos); liberar(gpu); liberar(lista.ptr)
  sair(0)
}

principal().catch((e) => falhar(String((e as Error)?.message ?? e)))
