"""Import an official Jimeng ZIP and copied v4 JSON via the local Hig MCP."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]


def node(*args, payload=None):
    result = subprocess.run(['node', *args], cwd=ROOT, check=True, encoding='utf-8',
                            input=json.dumps(payload), stdout=subprocess.PIPE)
    return json.loads(result.stdout)


def plan(data, names, hashes=None):
    # Share object mapping, ambiguity checks and stable batch IDs with the browser.
    return node('--input-type=module', '-e', """
        import fs from 'node:fs'
        import {convert,matchFiles,kindOf,batchKey} from './web/src/jimeng-map.js'
        const {data,names,hashes}=JSON.parse(fs.readFileSync(0,'utf8'))
        const nodes=convert(data)
        const files=names.map((label,index)=>({name:label.split('/').pop(),kind:kindOf(label),index}))
        const indices=matchFiles(nodes,files).map(f=>f?.index??null)
        console.log(JSON.stringify({nodes,indices,batchId:hashes?await batchKey(nodes,hashes):null}))
    """, payload=dict(data=data, names=names, hashes=hashes))


def probe(path):
    exe = ROOT / 'ffmpeg/bin/ffprobe.exe'
    if not exe.exists() and not shutil.which('ffprobe'):
        return {}
    result = subprocess.run([str(exe) if exe.exists() else 'ffprobe', '-v', 'error',
                             '-show_entries', 'stream=width,height:format=duration',
                             '-of', 'json', str(path)], check=True, stdout=subprocess.PIPE)
    info = json.loads(result.stdout)
    meta = {}
    for stream in info['streams']:
        if stream.get('width'):
            meta['resolution'] = f"{stream['width']}×{stream['height']}"
            break
    if info.get('format', {}).get('duration'):
        seconds = float(info['format']['duration'])
        if seconds > 0:
            meta['duration'] = seconds
    return meta


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('structure', type=Path)
    cli.add_argument('zip', type=Path)
    cli.add_argument('--check', action='store_true', help='verify without importing')
    args = cli.parse_args()
    data = json.loads(args.structure.read_text('utf-8-sig'))
    key = 'jimeng-' + data['source']['projectId']
    archive = 'tools/archive-film.mjs'
    existing = [p for p in node(archive, '--list') if p.get('projectKey') == key]
    if len(existing) > 1:
        raise SystemExit('项目标识重复')
    with zipfile.ZipFile(args.zip) as z, tempfile.TemporaryDirectory() as folder:
        names = z.namelist()
        mapped = plan(data, names)
        assets, hashes = [], []
        for i, (n, idx) in enumerate(zip(mapped['nodes'], mapped['indices'])):
            if idx is None:
                raise SystemExit('缺少唯一匹配，请在导入页手动指定 · ' + n['title'])
            info = z.infolist()[idx]
            if not 0 < info.file_size <= 1024**3:
                raise SystemExit('文件大小异常')
            path = Path(folder) / (str(i) + Path(info.filename).suffix.lower())
            with z.open(info) as src, path.open('xb') as dest:
                shutil.copyfileobj(src, dest)
            with path.open('rb') as src:
                hashes.append(hashlib.file_digest(src, 'sha256').hexdigest())
            take = dict(path=str(path), tool='即梦画布', **probe(path))
            prompt = n.pop('prompt')
            if prompt:
                take['prompt'] = prompt
            assets.append(dict(n, versions=[take]))
        batch = plan(data, names, hashes)['batchId']
        print(key, batch, len(assets), 'assets', len(data['edges']), 'edges')
        if args.check:
            return
        manifest = dict(projectKey=key, projectName=args.zip.stem, batchId=batch,
                        canvasName='即梦 · 原画布', assets=assets)
        if existing:
            manifest['projectId'] = existing[0]['projectId']
        file = Path(folder) / 'manifest.json'
        file.write_text(json.dumps(manifest), 'utf-8')
        result = node(archive, str(file))
        print(result)
        project, = node(archive, '--list', result['projectId'])
        page = next(c for c in project['canvases'] if c['id'] == result['canvasId'])
        actual = {a['key']: a for a in page['assets']}
        for a in assets:
            row = actual[a['key']]
            if (row['versionCount'] != 1 or row['inputs'] != a['inputs']
                    or any(row[k] != a[k] for k in ('folder', 'title', 'kind'))):
                raise SystemExit('请核对节点 ' + a['title'])
        print('Verified', len(actual), 'nodes')


if __name__ == '__main__':
    main()
