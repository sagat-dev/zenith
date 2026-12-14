// Janela PRÓPRIA, fora da tela (x:-5000), com conteúdo animado: alvo dos testes de captura (nunca captura a tela do usuário).
// Uso: electron janelaAnimada.cjs  (o título é ZenithJanelaDeTeste). O processo pai o encerra com kill() (ou sai sozinho em 120 s).
const { app, BrowserWindow } = require('electron')
app.on('window-all-closed', () => {})
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion')
app.commandLine.appendSwitch('disable-renderer-backgrounding')
app.commandLine.appendSwitch('disable-backgrounding-occluded-windows')
const html = '<title>ZenithJanelaDeTeste</title><body style="margin:0;background:#123"><canvas id=c width=1920 height=1080></canvas><script>const x=c.getContext("2d");let i=0;setInterval(()=>{i++;x.fillStyle="hsl("+(i*3%360)+",80%,40%)";x.fillRect(0,0,1920,1080);x.fillStyle="#fff";x.font="160px sans-serif";x.fillText(i,100,300)},16)</script>'
app.whenReady().then(async () => {
  const w = new BrowserWindow({ x: -5000, y: -5000, width: 1920, height: 1080, frame: false, skipTaskbar: true, focusable: false, show: false, webPreferences: { backgroundThrottling: false } })
  await w.loadURL('data:text/html,' + encodeURIComponent(html))
  w.showInactive()
  console.log('pronta', w.getTitle())
  setTimeout(() => app.exit(0), 120000)
})
