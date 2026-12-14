// Página oculta que captura o som do PC (loopback do Chromium) e manda PCM float32 intercalado, 48 kHz estéreo,
// em blocos de ~100 ms para o processo principal. O main entrega isso ao ffmpeg. Sem React, sem estilo.
const { ipcRenderer } = (window as unknown as { require: (m: string) => { ipcRenderer: { send: (c: string, ...a: unknown[]) => void } } }).require('electron')

const CODIGO_WORKLET = `
class Pcm extends AudioWorkletProcessor {
  process(entradas) {
    const c = entradas[0]
    if (c && c.length) {
      const L = c[0], R = c[1] || c[0], n = L.length
      const o = new Float32Array(n * 2)
      for (let k = 0; k < n; k++) { o[2 * k] = L[k]; o[2 * k + 1] = R[k] }
      this.port.postMessage(o, [o.buffer])
    }
    return true
  }
}
registerProcessor('zenith-pcm', Pcm)
`

const BLOCO = 4800 * 2 // 100 ms em floats intercalados

async function iniciar(): Promise<void> {
  try {
    const fluxo = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: true })
    fluxo.getVideoTracks().forEach((t) => t.stop())
    const trilhas = fluxo.getAudioTracks()
    if (!trilhas.length) throw new Error('o Windows não entregou a trilha de som')
    const ctx = new AudioContext({ sampleRate: 48000 })
    await ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([CODIGO_WORKLET], { type: 'text/javascript' })))
    const fonte = ctx.createMediaStreamSource(new MediaStream(trilhas))
    const no = new AudioWorkletNode(ctx, 'zenith-pcm', { outputChannelCount: [2] })
    let acumulado = new Float32Array(BLOCO * 4)
    let usado = 0
    no.port.onmessage = (ev: MessageEvent<Float32Array>) => {
      const dados = ev.data
      if (usado + dados.length > acumulado.length) {
        const maior = new Float32Array(Math.max(acumulado.length * 2, usado + dados.length))
        maior.set(acumulado.subarray(0, usado))
        acumulado = maior
      }
      acumulado.set(dados, usado)
      usado += dados.length
      while (usado >= BLOCO) {
        ipcRenderer.send('captura:pcm', acumulado.slice(0, BLOCO).buffer)
        acumulado.copyWithin(0, BLOCO, usado)
        usado -= BLOCO
      }
    }
    fonte.connect(no)
    no.connect(ctx.destination) // a saída é silêncio; só mantém o nó vivo
    trilhas[0].onended = () => ipcRenderer.send('captura:erro', 'a captura do som terminou')
  } catch (e) {
    ipcRenderer.send('captura:erro', e instanceof Error ? e.message : String(e))
  }
}

void iniciar()
