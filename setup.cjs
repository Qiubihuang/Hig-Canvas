const fs = require('node:fs')
const {spawnSync} = require('node:child_process')
const {createHash} = require('node:crypto')
const platform = require('./platform.cjs').platformFor()
process.chdir(__dirname)
function npm(dir, ...args) {
  const [exe, ...prefix] = platform.npm
  const result = spawnSync(exe, [...prefix, ...args], {cwd:dir,stdio:'inherit'})
  if (result.status !== 0) process.exit(result.status || 1)
}
let rebuild = !fs.existsSync('web/dist/index.html') || !process.argv.includes('--ensure')
for (const dir of ['server','web','tools']) {
  if (dir === 'tools' && fs.existsSync(platform.hf)) continue
  const stamp = dir + '/node_modules/.hig-installed'
  const hash = createHash('sha256').update((process.platform === 'darwin' ? 'darwin' : '') + process.version + process.arch)
    .update(fs.readFileSync(dir+'/package-lock.json')).update(fs.readFileSync(dir+'/package.json')).digest('hex')
  if (fs.existsSync(stamp) && fs.readFileSync(stamp,'utf8') === hash &&
      (dir !== 'tools' || fs.existsSync(platform.vendor))) continue
  if (dir !== 'tools') rebuild = true
  npm(dir,'ci','--prefer-offline','--no-audit','--no-fund','--fetch-retries=4', ...(dir==='tools'?['--ignore-scripts']:[]))
  if (dir === 'tools') {
    console.log('Downloading Higgsfield CLI (3 minute timeout)...')
    const result = spawnSync(process.execPath,['install.js'],{cwd:'tools/node_modules/@higgsfield/cli',stdio:'inherit',timeout:180000})
    if (result.status !== 0) console.warn('Download failed. Retry setup or install '+platform.hf+' manually.')
  }
  if (dir === 'tools' && !fs.existsSync(platform.vendor)) {
    console.error('Missing Higgsfield CLI. Check network and retry setup.')
    continue
  }
  fs.writeFileSync(stamp,hash)
}
if (!fs.existsSync('web/public/plaza')) process.env.VITE_PORTABLE='1'
if (rebuild) npm('web','run','build')
console.log('Hig Canvas ready. Start with the launcher.')
