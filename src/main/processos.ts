// Lista os caminhos dos executáveis em execução SEM PowerShell: chamadas nativas do Windows via koffi,
// no próprio processo principal (EnumProcesses + OpenProcess + QueryFullProcessImageNameW + CloseHandle).
// Cache por PID: só pergunta o caminho de PIDs novos (o caminho de um processo não muda).

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000

export interface ListadorNativo {
  listar(): string[]
}

/** Devolve null se o koffi não carregar (aí o vigia cai para o PowerShell). */
export function criarListadorNativo(): ListadorNativo | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const koffi = require('koffi')
    const k32 = koffi.load('kernel32.dll')
    const enumProcesses = k32.func('bool K32EnumProcesses(_Out_ uint32_t *pids, uint32_t cb, _Out_ uint32_t *needed)')
    const openProcess = k32.func('void *OpenProcess(uint32_t access, bool inherit, uint32_t pid)')
    const queryNome = k32.func('bool QueryFullProcessImageNameW(void *h, uint32_t flags, _Out_ uint16_t *buf, _Inout_ uint32_t *size)')
    const closeHandle = k32.func('bool CloseHandle(void *h)')

    const cache = new Map<number, string>() // '' = sem acesso / sem caminho
    const pids = new Uint32Array(4096)
    const necessario = new Uint32Array(1)
    const nome = new Uint16Array(1024)
    const tamanho = new Uint32Array(1)

    const caminhoDe = (pid: number): string => {
      const h = openProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid)
      if (!h) return ''
      try {
        tamanho[0] = nome.length
        if (!queryNome(h, 0, nome, tamanho)) return ''
        return Buffer.from(nome.buffer, nome.byteOffset, tamanho[0] * 2).toString('utf16le')
      } finally {
        closeHandle(h)
      }
    }

    const listar = (): string[] => {
      if (!enumProcesses(pids, pids.byteLength, necessario)) throw new Error('EnumProcesses falhou')
      const n = Math.min(pids.length, necessario[0] / 4)
      const vivos = new Set<number>()
      const saida: string[] = []
      for (let i = 0; i < n; i++) {
        const pid = pids[i]
        if (pid === 0) continue
        vivos.add(pid)
        let c = cache.get(pid)
        if (c === undefined) {
          c = caminhoDe(pid)
          cache.set(pid, c)
        }
        if (c) saida.push(c)
      }
      for (const pid of cache.keys()) if (!vivos.has(pid)) cache.delete(pid)
      return saida
    }
    // Teste de fumaça: o nosso próprio processo tem que aparecer.
    const teste = listar()
    if (!teste.some((c) => c.toLowerCase() === process.execPath.toLowerCase())) throw new Error('listagem nativa não achou o próprio processo')
    return { listar }
  } catch (e) {
    console.warn('[vigia] listagem nativa indisponível, usando PowerShell:', (e as Error).message)
    return null
  }
}
