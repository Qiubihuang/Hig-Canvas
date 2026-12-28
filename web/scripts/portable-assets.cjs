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
  "icon-libtv.svg": "PanelsTopLeft",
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
const plaza = ["anime.webp","art_explosion.webp","blooming.webp","bullet_time.webp","char-chen.webp","char-lin.webp","cinema.webp","closeup.webp","crane.jpg","cyber.webp","dark_magic.webp","docu.webp","fast.webp","fire_breath.webp","four_seasons.webp","golden.webp","guofeng.webp","ice.webp","kiss_camera.webp","linxia-courier.png","locked.jpg","low.webp","noir.webp","orbit.jpg","pastel.webp","push.jpg","rule3.webp","scifi.webp","slomo.webp","slow.webp","spiral_ascent.webp","steady.webp","storm_magic.webp","study-anime.jpg","study-cinema.jpg","study-closeup.jpg","study-cyber.jpg","study-docu.jpg","study-golden.jpg","study-guofeng.jpg","study-ice.jpg","study-low.jpg","study-noir.jpg","study-pastel.jpg","study-rule3.jpg","study-scifi.jpg","study-sym.jpg","study-teal-amber.jpg","study-wide.jpg","sym.webp","teal-amber.webp","track.jpg","truman_show.webp","wide.webp"]
const mark = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="512" height="512"><rect width="64" height="64" rx="15" fill="#171821"/><path fill="#85e7fe" d="M17 12h9v16h14V12h9v40h-9V36H26v16h-9z"/></svg>'
async function build(){
  process.chdir(__dirname+'/../dist')
  for(const dir of ['hig-icons','direction','plaza']) fs.mkdirSync(dir,{recursive:true})
  if(!fs.existsSync('hig-mark.png')) await sharp(Buffer.from(mark)).png().toFile('hig-mark.png')
  fs.copyFileSync('../node_modules/lucide-react/LICENSE','hig-icons/LICENSE.txt')
  for(const [file,name] of Object.entries(names)){
    if(fs.existsSync('hig-icons/'+file)) continue
    fs.writeFileSync('hig-icons/'+file,name==='PanelsTopLeft'?mark:renderToStaticMarkup(createElement(icons[name],{color:'white'})))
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
