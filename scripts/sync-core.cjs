'use strict';
// Each host must be self-contained after packaging.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const hosts = ['apps/browser/src', 'apps/codex/copy/vendor', 'apps/antigravity/core'];
for (const file of ['latex-normalizer.js', 'word-mathml.js', 'word-text.js', 'vendor/katex.min.js', 'vendor/KATEX-LICENSE.txt']) {
  for (const dir of hosts) {
    const agy = dir === hosts[2];
    // Antigravity preserves CSS italics and vertical alignment on pasted spans.
    if (agy && file === 'word-text.js') continue;
    const name = dir === hosts[0] ? file : path.basename(file);
    const destination = path.join(root, dir, agy ? name.replace(/\.js$/, '.cjs') : name);
    fs.mkdirSync(path.dirname(destination), {recursive:true});
    fs.copyFileSync(path.join(root, 'packages/core', file), destination);
  }
}
