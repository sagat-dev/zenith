// Coloca o ícone no Zenith.exe sem precisar do winCodeSign completo (que exige symlink = modo desenvolvedor).
// Usa o rcedit que o electron-builder já baixou em %LOCALAPPDATA%\electron-builder\Cache\winCodeSign.
const { execFileSync } = require('child_process')
const fs = require('fs')
const path = require('path')

exports.default = async function (ctx) {
  const exe = path.join(ctx.appOutDir, `${ctx.packager.appInfo.productFilename}.exe`)
  const base = path.join(process.env.LOCALAPPDATA || '', 'electron-builder', 'Cache', 'winCodeSign')
  let rcedit = null
  if (fs.existsSync(base)) {
    for (const d of fs.readdirSync(base)) {
      const c = path.join(base, d, 'rcedit-x64.exe')
      if (fs.existsSync(c)) rcedit = c
    }
  }
  if (!rcedit) return console.log('  • afterPack: rcedit não encontrado, exe fica com o ícone padrão')
  const ico = path.join(ctx.packager.projectDir, 'assets', 'icon.ico')
  execFileSync(rcedit, [exe, '--set-icon', ico, '--set-version-string', 'ProductName', 'Zenith', '--set-version-string', 'FileDescription', 'Zenith'])
  console.log('  • afterPack: ícone embutido no exe')
}
