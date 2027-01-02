// Keep optional local preview packs intact. Supply original placeholders for clean installs.
const fs = require('node:fs')
const sharp = require('../../server/node_modules/sharp')
const icons = require('lucide-react')
const {createElement} = require('react')
const {renderToStaticMarkup} = require('react-dom/server')
const names = {
  "banana.svg": "Banana",
  "clip-toolbar-volume-off.svg": "VolumeX",
  "clip-toolbar-volume.svg": "Volume2",
  "focus.svg": "Focus",
  "icon-3d-package.svg": "Box",
  "icon-3d-sphere.svg": "Orbit",
  "icon-ai-clipper.svg": "Scissors",
  "icon-assets-new.svg": "FolderOpen",
  "icon-assets-shape.svg": "Shapes",
  "icon-clapboard-sparkle-filled.svg": "Clapperboard",
  "icon-editor-studio.svg": "Film",
  "icon-flux.svg": "Zap",
  "icon-gift.svg": "Gift",
  "icon-kling.svg": "Video",
  "icon-list-bullets.svg": "List",
  "icon-man-half.svg": "UserRound",
  "icon-model.svg": "Boxes",
  "icon-node.svg": "Workflow",
  "icon-openai.svg": "Aperture",
  "icon-pause-filled.svg": "Pause",
  "icon-play-filled.svg": "Play",
  "icon-qwen.svg": "Sparkles",
  "icon-scene.svg": "Frame",
  "icon-seed-filled.svg": "AudioLines",
  "icon-smart-clip.svg": "Scissors",
  "icon-tool-box-24.svg": "Briefcase",
  "icon-tool-box.svg": "Briefcase",
  "icon-video.svg": "Video",
  "icon-volume-off.svg": "VolumeX",
  "model-tag-image.svg": "Image",
  "model-tag-video.svg": "Film",
  "toolbar-q4-layers.svg": "Layers"
}
const plaza = ['char-chen.webp','char-lin.webp','linxia-courier.png']
async function build(){
  process.chdir(__dirname+'/../dist')
  for(const dir of ['hig-icons','direction','plaza']) fs.mkdirSync(dir,{recursive:true})
  // Keep legacy URLs in existing bookmarks and installed apps on the current mark.
  for(const name of ['hig-mark.png','app-icon-512.png']) fs.copyFileSync('hig-brand.png',name)
  fs.copyFileSync('hig-brand.svg','hig-icons/icon-libtv.svg')
  const png=await sharp('hig-brand.svg').resize(48).png().toBuffer()
  const ico=Buffer.from([0,0,1,0,1,0,48,48,0,0,1,0,32,0,0,0,0,0,22,0,0,0])
  ico.writeUInt32LE(png.length,14)
  fs.writeFileSync('favicon.ico',Buffer.concat([ico,png]))
  fs.copyFileSync('../node_modules/lucide-react/LICENSE','hig-icons/LICENSE.txt')
  for(const [file,name] of Object.entries(names)){
    if(fs.existsSync('hig-icons/'+file)) continue
    fs.writeFileSync('hig-icons/'+file,renderToStaticMarkup(createElement(icons[name],{color:'white'})))
  }
  const previews = ['direction/view.webp',...plaza.map(f=>'plaza/'+f)]
  for(const [key,count] of Object.entries({camera:22,composition:12,style:17,'still-style':17,rhythm:9,'still-rhythm':9,palette:18,icon:5}))
    for(let i=0;i<count;i++) previews.push('direction/'+key+i+(key==='icon'?'.png':'.webp'))
  for(const [i,file] of previews.entries()){
    if(fs.existsSync(file)) continue
    const color=['#54788e','#ae7058','#8875ab','#437e78','#ac9254'][i%5]
    const svg='<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200"><rect width="320" height="200" fill="'+color+'"/><circle cx="'+(60+i*61%190)+'" cy="85" r="45" fill="#fff" opacity=".6"/><path d="M0 150L120 110L240 165L320 90V200H0Z" fill="#161924" opacity=".65"/></svg>'
    await sharp(Buffer.from(svg)).toFile(file)
  }
}
build().catch(err=>{console.error(err); process.exitCode=1})
