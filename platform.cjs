const path = require('node:path')

function platformFor(os = process.platform) {
  const mac = os === 'darwin'
  const hf = mac ? 'hf' : 'hf.exe'
  return {
    hf,
    vendor: 'tools/node_modules/@higgsfield/cli/vendor/' + hf,
    npm: mac ? ['npm'] : ['cmd.exe', '/d', '/c', 'npm.cmd'],
    browser(url) {
      if (mac) return ['/usr/bin/open', url]
      const ps = path.win32.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')
      return [ps, '-NoProfile', '-NonInteractive', '-Command',
        "$ErrorActionPreference='Stop'; Start-Process -FilePath '" + url + "'"]
    }
  }
}

module.exports = {platformFor}
