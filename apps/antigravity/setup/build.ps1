param([Parameter(Mandatory=$true)][string]$Work, [Parameter(Mandatory=$true)][string]$Output, [switch]$ReusePayload)
$ErrorActionPreference='Stop'
$version=(Get-Content -LiteralPath (Join-Path $PSScriptRoot '..\plugin.json') -Raw -Encoding utf8|ConvertFrom-Json).version
$node=(Get-Command node.exe).Source
if(!(Test-Path -LiteralPath $Work)){New-Item -ItemType Directory -Path $Work|Out-Null}
if(!(Test-Path -LiteralPath $Output)){New-Item -ItemType Directory -Path $Output|Out-Null}
if(!$ReusePayload){
  if((Get-AuthenticodeSignature -LiteralPath $node).Status -ne 'Valid'){throw 'Invalid Node signature.'}
  if(!(Test-Path -LiteralPath "$Work\NODE-LICENSE.txt")){
    Invoke-WebRequest -UseBasicParsing -Uri 'https://raw.githubusercontent.com/nodejs/node/v24.15.0/LICENSE' -OutFile "$Work\NODE-LICENSE.txt"
  }
  $helper = Join-Path $PSScriptRoot '..\core\clipboard-win64.exe'
  $pin = '3111fcffb0923891d6ca76800aa5b658cac3ec1a767b78927320c53dde9f568e'
  if(!(Test-Path -LiteralPath $helper) -or (Get-FileHash -LiteralPath $helper).Hash -ne $pin){
    & "$PSScriptRoot\..\scripts\build-clipboard.ps1" -BuildDir $Work
    $pin = (Get-FileHash -LiteralPath "$Work\clipboard-win64.exe").Hash.ToLowerInvariant()
  }
  python "$PSScriptRoot\pack.py" $Work (npm.cmd config get cache) $node $pin
  if($LASTEXITCODE -ne 0){throw 'Payload build failed.'}
}
$exe=Join-Path $Output "ChatFacet-Antigravity-Setup-$version-win-x64.exe"
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /warnaserror+ /r:Microsoft.CSharp.dll /r:System.IO.Compression.dll /r:System.Windows.Forms.dll /r:System.Drawing.dll /r:System.Web.Extensions.dll "/win32manifest:$PSScriptRoot\app.manifest" "/win32icon:$Work\logo.ico" "/resource:$Work\payload.zip,payload" "/resource:$Work\logo.png,logo" "/out:$exe" "$Work\Build.cs" "$PSScriptRoot\Installer.cs" "$PSScriptRoot\Setup.cs"
if($LASTEXITCODE -ne 0){throw 'Compiler failed.'}
$p=Start-Process -FilePath $exe -ArgumentList '/verify' -WindowStyle Hidden -PassThru -Wait
if($p.ExitCode -ne 0){throw 'Embedded payload verification failed.'}
$hash=(Get-FileHash -LiteralPath $exe -Algorithm SHA256).Hash.ToLowerInvariant()
[IO.File]::WriteAllText("$exe.sha256","$hash  $([IO.Path]::GetFileName($exe))"+[Environment]::NewLine,[Text.Encoding]::ASCII)
Get-Item -LiteralPath $exe |Format-List FullName,Length
