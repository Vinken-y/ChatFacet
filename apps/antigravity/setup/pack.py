"""Make an offline payload from the lock file, not the developer's live install."""
from pathlib import Path, PurePosixPath
import base64, hashlib, io, json, os, sys, tarfile, zipfile
import fitz
from PIL import Image

root = Path(__file__).resolve().parent.parent
dest = Path(sys.argv[1])
cache = Path(sys.argv[2]) / "_cacache" / "content-v2"
node = Path(sys.argv[3])
version = json.loads((root/"plugin.json").read_text(encoding="utf-8"))["version"]
lock = json.loads((root/"package-lock.json").read_text(encoding="utf-8"))
def require(ok, message):
    if not ok: raise ValueError(message)

require(version == lock["version"] == lock["packages"][""]["version"] == json.loads((root/"package.json").read_text())["version"],"Version mismatch")
require('version: "'+version+'"' in (root/'lib/mcp.mjs').read_text(encoding='utf-8'),"MCP version mismatch")
sha = lambda data: hashlib.sha256(data).hexdigest()
require(sha(node.read_bytes())=="3331e1ffe19874215472217c5e94f5a0c6d8e18c4ac7111d3937aa0ad5e9b4a5","Unexpected Node binary")
license_file = dest/"NODE-LICENSE.txt"
require(sha(license_file.read_bytes())=="4573185d56580da2b890ba34a85a409257640f1c5632eade4300137266194d18","Unexpected Node license")
with fitz.open(str(root/'assets/logo.svg')) as svg:
    pix = svg[0].get_pixmap(matrix=fitz.Matrix(8,8),alpha=True)
    im = Image.frombytes('RGBA',(pix.width,pix.height),pix.samples)
    im.save(dest/'logo.ico',sizes=[(i,i) for i in (16,24,32,48,64,128,256)])
    im.resize((128,128),Image.Resampling.LANCZOS).save(dest/'logo.png')
entries = {}
payload = dest/"payload.zip"
with zipfile.ZipFile(payload,"w",zipfile.ZIP_DEFLATED,compresslevel=6) as z:
    def put(name,data):
        if entries.get(name.lower()) == sha(data): return
        parts=name.split('/')
        require(not any(x in ('','.','..') or ':' in x or '\\' in x for x in parts) and name.lower() not in entries, name)
        entries[name.lower()] = sha(data)
        z.writestr(name,data)
    for name in ['plugin.json','package.json','package-lock.json','README.md','THIRD-PARTY-POWERTOOLS-LICENSE.txt','assets/logo.svg','sidecars/native/main.mjs','sidecars/native/sidecar.json']:
        put(name,(root/name).read_bytes())
    for folder,exts in [('core',['.mjs','.cjs','.txt','.cpp','.exe']),('lib',['.mjs']),('ui',['.js','.css','.html'])]:
        for p in sorted((root/folder).iterdir()):
            if p.suffix not in exts: continue
            if p.suffix=='.exe':
                require(p.name=='clipboard-win64.exe' and sha(p.read_bytes())==sys.argv[4], p)
            put(folder+'/'+p.name,p.read_bytes())
    require("core/clipboard-win64.exe" in entries, "Missing clipboard helper")
    for prefix,info in lock["packages"].items():
        if not prefix: continue
        require(prefix.startswith("node_modules/") and not info.get('hasInstallScript'),prefix)
        algo,b64=info["integrity"].split('-',1)
        digest=base64.b64decode(b64).hex()
        raw=(cache/algo/digest[:2]/digest[2:4]/digest[4:]).read_bytes()
        require(hashlib.new(algo,raw).hexdigest()==digest,prefix)
        with tarfile.open(fileobj=io.BytesIO(raw),mode='r:gz') as t:
            for f in t:
                if f.isdir():continue
                require(f.isfile() and f.name.startswith('package/'),f.name)
                name=prefix+'/'+str(PurePosixPath(f.name[8:]))
                if name.endswith(('.map','.d.ts')) or name.startswith(('node_modules/@modelcontextprotocol/sdk/dist/cjs/examples/','node_modules/@modelcontextprotocol/sdk/dist/esm/examples/')):
                    continue
                data=t.extractfile(f).read()
                if name.endswith('/package.json') and name==prefix+'/package.json':
                    require(json.loads(data)["version"]==info["version"],name)
                put(name,data)
        require(prefix.lower()+'/package.json' in entries,prefix)
    put('runtime/node.exe',node.read_bytes())
    put('runtime/LICENSE.txt',license_file.read_bytes())
fingerprint=sha(payload.read_bytes())
(dest/'manifest.json').write_text(json.dumps(entries,indent=2),encoding='utf-8')
(dest/'Build.cs').write_text('using System.Reflection;\n[assembly:AssemblyVersion("'+version+'.0")]\n[assembly:AssemblyProduct("ChatFacet")]\n[assembly:AssemblyTitle("ChatFacet Setup")]\nstatic class Build {public const string Version="'+version+'";public const string Digest="'+fingerprint+'";public const int Files='+str(len(entries))+';}\n',encoding='utf-8')
print(version,len(entries),fingerprint,payload.stat().st_size)
