from pathlib import Path
import json
import sys
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
app = root / 'apps/browser'
version = json.loads((app / 'manifest.json').read_text('utf-8'))['version']
name = 'ChatFacet-Browser-' + version
out = Path(sys.argv[1])
out.mkdir(exist_ok=True, parents=True)
files = ['manifest.json', 'popup.css', 'popup.html', 'popup.js']
for folder, patterns in {'_locales': ['*/messages.json'], 'fonts': ['*.woff2', '*-OFL.txt'],
                         'icons': ['*.png'], 'src': ['*.css', '*.js', 'vendor/katex.min.js', 'vendor/KATEX-LICENSE.txt']}.items():
    for pattern in patterns:
        files.extend(sorted(f.relative_to(app).as_posix() for f in (app / folder).glob(pattern)))
for js in ['latex-normalizer.js', 'word-mathml.js', 'word-text.js', 'vendor/katex.min.js']:
    assert (app / 'src' / js).read_bytes() == (root / 'packages/core' / js).read_bytes()
with ZipFile(out / (name + '.zip'), 'x', ZIP_DEFLATED) as z:
    for file in files:
        z.write(app / file, name + '/' + file)
    for file in ['LICENSE', 'THIRD_PARTY_NOTICES.md', 'PRIVACY.md']:
        z.write(root / file, name + '/' + file)
    z.write(root / 'docs/browser-install.txt', name + '/INSTALL.txt')
