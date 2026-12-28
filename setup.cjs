const fs = require('node:fs')
const {spawnSync} = require('node:child_process')
const {createHash} = require('node:crypto')
process.chdir(__dirname)
function npm(dir, ...args) {
  const result = spawnSync('cmd.exe', ['/d','/c','npm.cmd', ...args], {cwd:dir,stdio:'inherit'})
  if (result.status !== 0) process.exit(result.status || 1)
}
for (const dir of ['server','web','tools']) {
  if (dir === 'tools' && fs.existsSync('hf.exe')) continue
  const stamp = dir + '/node_modules/.hig-installed'
  const hash = createHash('sha256').update(process.version + process.arch)
    .update(fs.readFileSync(dir+'/package-lock.json')).update(fs.readFileSync(dir+'/package.json')).digest('hex')
  if (fs.existsSync(stamp) && fs.readFileSync(stamp,'utf8') === hash &&
      (dir !== 'tools' || fs.existsSync('tools/node_modules/@higgsfield/cli/vendor/hf.exe'))) continue
  npm(dir,'ci','--prefer-offline','--no-audit','--no-fund','--fetch-retries=4', ...(dir==='tools'?['--ignore-scripts']:[]))
  if (dir === 'tools') {
    console.log('Downloading Higgsfield CLI (3 minute timeout)...')
    const result = spawnSync(process.execPath,['install.js'],{cwd:'tools/node_modules/@higgsfield/cli',stdio:'inherit',timeout:180000})
    if (result.status !== 0) console.warn('Download failed. Retry setup or install hf.exe manually.')
  }
  if (dir === 'tools' && !fs.existsSync('tools/node_modules/@higgsfield/cli/vendor/hf.exe')) {
    console.error('Missing Higgsfield CLI. Check network and retry setup.')
    continue
  }
  fs.writeFileSync(stamp,hash)
}
if (!fs.existsSync('web/public/plaza')) process.env.VITE_PORTABLE='1'
npm('web','run','build')
console.log('Hig Canvas ready. Start with the launcher.')
