# Build and test

Use Node.js 24 and Python 3. Run these commands from the repository root. Each app has an independent lockfile.

~~~sh
npm ci --prefix apps/browser --ignore-scripts
npm ci --prefix apps/codex --ignore-scripts
npm ci --prefix apps/antigravity --ignore-scripts
npm test
python scripts/browser-zip.py dist
~~~

The test command runs scripts/sync-core.cjs first. Run the same script after changing shared files. It copies the LaTeX normalizer, Word MathML converter and KaTeX from packages/core into the host layouts. Browser and Codex share word-text.js. Antigravity retains its handling of CSS italics and vertical alignment. Generated files are ignored by Git. The unpacked browser root is apps/browser after synchronization.

## Windows packages

Use Windows x64, Windows PowerShell 5.1 and .NET Framework 4.8. For Antigravity use signed Node.js 24.15.0 x64, MSVC x64 Build Tools, Windows SDK, Python with PyMuPDF and Pillow. The packer checks npm archive integrity, the Node binary and the license. Keep the npm cache used by npm ci. Supply empty absolute work and output folders. The helper is compiled if the pinned release binary is unavailable.

~~~powershell
$work = (New-Item -ItemType Directory -Path ./dist/work).FullName
$out = (New-Item -ItemType Directory -Path ./dist/packages).FullName
$codex = (New-Item -ItemType Directory -Path "$work/codex").FullName
node scripts/sync-core.cjs
& ./apps/codex/build.ps1 -WorkDir $codex
$verify = (Resolve-Path ./apps/codex/verify.cjs).Path
Push-Location $codex
try { node $verify } finally { Pop-Location }
& ./apps/antigravity/setup/build.ps1 -Work "$work/agy" -Output $out
python apps/antigravity/setup/verify.py "$out/ChatFacet-Antigravity-Setup-0.4.9-win-x64.exe" "$work/agy"
~~~

The Codex distribution is the setup executable with the launcher embedded. The Antigravity setup verifier creates marked profiles inside the work directory. Use synthetic text for issues, tests and images. Never include account data, private conversations, local paths, service credentials or settings. See [release checks](docs/RELEASE_PROCESS.md).
