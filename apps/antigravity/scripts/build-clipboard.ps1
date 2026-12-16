param([string]$BuildDir = $env:TEMP)
$ErrorActionPreference = 'Stop'
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$vs = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
if (!$vs) { throw 'Install MSVC x64 Build Tools first.' }
$vc = (Get-ChildItem -LiteralPath "$vs\VC\Tools\MSVC" -Directory | Sort-Object Name -Descending | Select-Object -First 1).FullName
$kits = (Get-ItemProperty -LiteralPath 'HKLM:\SOFTWARE\Microsoft\Windows Kits\Installed Roots').KitsRoot10
$sdk = (Get-ChildItem -LiteralPath "$kits\Include" -Directory | Where-Object { Test-Path -LiteralPath "$($_.FullName)\um\Windows.h" } | Sort-Object Name -Descending | Select-Object -First 1).Name
$core = Join-Path (Split-Path $PSScriptRoot -Parent) 'core'
& "$vc\bin\Hostx64\x64\cl.exe" /nologo /W4 /WX /O2 /MT /EHsc /GS /guard:cf `
    "/I$vc\include" "/I$kits\Include\$sdk\um" "/I$kits\Include\$sdk\shared" "/I$kits\Include\$sdk\ucrt" `
    "/Fo$BuildDir\clipboard-win64.obj" "/Fe$BuildDir\clipboard-win64.exe" "$core\clipboard-win64.cpp" `
    /link /DYNAMICBASE /NXCOMPAT /INCREMENTAL:NO "/LIBPATH:$vc\lib\x64" "/LIBPATH:$kits\Lib\$sdk\um\x64" "/LIBPATH:$kits\Lib\$sdk\ucrt\x64" user32.lib
if ($LASTEXITCODE -ne 0) { throw 'Clipboard build failed.' }
Copy-Item -LiteralPath "$BuildDir\clipboard-win64.exe" -Destination "$core\clipboard-win64.exe"
