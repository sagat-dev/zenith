import { existsSync } from 'fs'
import { app, BrowserWindow } from 'electron'
import { readFileSync, writeFileSync } from 'fs'
import { join } from 'path'

// Rasteriza assets/icon.svg (janela oculta, 256 px) e monta assets/icon.ico com PNGs dentro
// (formato aceito pelo Windows Vista+). Os tamanhos menores saem do 256 reduzido.

const TAMANHOS = [16, 24, 32, 48, 64, 128, 256]

export async function gerarIcone(): Promise<void> {
  // Desde 2026-12-14 o ícone vem da logo dele (assets/logo/, feita no Gemini e tratada em Python).
  // Não regerar a partir do SVG antigo, senão o ícone dele é sobrescrito.
  if (existsSync(join(app.getAppPath(), 'assets/logo/icone_1024.png'))) {
    console.log('o ícone agora vem de assets/logo/ (logo do Felipe); nada a fazer')
    return
  }
  const raiz = app.getAppPath()
  const win = new BrowserWindow({
    width: 256,
    height: 256,
    show: false,
    frame: false,
    transparent: true,
    useContentSize: true,
    backgroundColor: '#00000000'
  })
  const svg = readFileSync(join(raiz, 'assets/icon.svg')).toString('base64')
  await win.loadURL('about:blank')
  await win.webContents.executeJavaScript(`document.body.style.cssText='margin:0;background:transparent;overflow:hidden';
    document.body.innerHTML='<img src="data:image/svg+xml;base64,${svg}" width="256" height="256" style="display:block">';
    new Promise(r => document.querySelector('img').decode().then(r))`)
  await new Promise((r) => setTimeout(r, 500))
  const grande = await win.webContents.capturePage()
  win.destroy()

  const pngs = TAMANHOS.map((t) => grande.resize({ width: t, height: t, quality: 'best' }).toPNG())
  writeFileSync(join(raiz, 'assets/icon.png'), pngs[pngs.length - 1])

  const cab = Buffer.alloc(6)
  cab.writeUInt16LE(0, 0)
  cab.writeUInt16LE(1, 2)
  cab.writeUInt16LE(pngs.length, 4)
  const dir = Buffer.alloc(16 * pngs.length)
  let deslocamento = 6 + dir.length
  pngs.forEach((png, i) => {
    const t = TAMANHOS[i]
    const o = i * 16
    dir.writeUInt8(t >= 256 ? 0 : t, o)
    dir.writeUInt8(t >= 256 ? 0 : t, o + 1)
    dir.writeUInt16LE(1, o + 4)
    dir.writeUInt16LE(32, o + 6)
    dir.writeUInt32LE(png.length, o + 8)
    dir.writeUInt32LE(deslocamento, o + 12)
    deslocamento += png.length
  })
  writeFileSync(join(raiz, 'assets/icon.ico'), Buffer.concat([cab, dir, ...pngs]))
  console.log('icone gerado:', join(raiz, 'assets/icon.ico'))
}
