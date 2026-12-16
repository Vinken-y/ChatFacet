param([Parameter(Mandatory=$true)][string]$WorkDir)
$ErrorActionPreference='Stop'
$src=$PSScriptRoot
$work=(Get-Item -LiteralPath $WorkDir).FullName
$csc="$env:windir\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
Set-Location -LiteralPath $work
node "$src\bundle.cjs" "$work"
if($LASTEXITCODE){throw 'bundle failed'}
$opts=@('/nologo','/optimize+','/platform:x64','/codepage:65001','/r:System.Web.Extensions.dll','/r:System.Windows.Forms.dll','/r:Microsoft.CSharp.dll','/resource:payload.gz,payload','/resource:LICENSES.txt,notices',"$src\Launcher.cs","$src\Bridge.cs")
& $csc /target:winexe /out:ChatFacet.exe @opts
if($LASTEXITCODE){throw 'compile failed'}
& $csc /target:winexe /out:ChatFacet-Setup.exe /resource:ChatFacet.exe,program @opts
if($LASTEXITCODE){throw 'setup compile failed'}
$run=Start-Process -FilePath "$work\ChatFacet.exe" -ArgumentList '--check-only' -WindowStyle Hidden -Wait -PassThru
"read only check exit=$($run.ExitCode)"
if($run.ExitCode -ne 0){Write-Warning "Codex desktop prerequisites were not detected on the build machine."}
Get-Item -LiteralPath "$work\ChatFacet.exe"|Select-Object Length,@{n='name';e={$_.VersionInfo.ProductName}}
