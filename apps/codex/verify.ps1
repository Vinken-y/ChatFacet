param([int]$FixturePid)
$ErrorActionPreference='Stop'
$assembly=[Reflection.Assembly]::LoadFrom((Get-Item -LiteralPath '.\ChatFacet.exe').FullName)
$flags=[Reflection.BindingFlags]'NonPublic,Static'
$launcher=[Reflection.Assembly]::LoadFrom((Get-Item -LiteralPath '.\ChatFacet-Setup.exe').FullName).GetType('Launcher')
$work=(Get-Location).Path
if(!(Test-Path -LiteralPath "$work\payload.gz")){throw 'Build the payload in scratch first'}
$target=Join-Path $work ('test install '+[guid]::NewGuid().ToString('N'))
$desktop=Join-Path $target 'mock desktop'
$dir=Join-Path $target 'program files'
New-Item -ItemType Directory -Path $desktop|Out-Null
$install=$launcher.GetMethod('Install',$flags)
$setupArgs=[object[]]@($dir.PSObject.BaseObject,$desktop.PSObject.BaseObject)
$install.Invoke($null,$setupArgs)
$installed=Join-Path $dir 'ChatFacet.exe'
if((Get-FileHash -LiteralPath $installed).Hash -ne (Get-FileHash -LiteralPath '.\ChatFacet.exe').Hash){throw 'binary mismatch'}
$link=(New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $desktop 'ChatFacet for Codex.lnk'))
if($link.TargetPath -ne $installed){throw 'shortcut mismatch'}
$install.Invoke($null,$setupArgs)
'PASS isolated installation, upgrade and shortcut'
$fixture=Get-Process -Id $FixturePid
if($fixture.ProcessName -ne 'node'){throw 'test server required'}
$bridge=$assembly.GetType('Bridge')
$a=[object[]]@($fixture.PSObject.BaseObject,0,$null)
for($i=0;$i -lt 3;$i++){
  if(!$bridge.GetMethod('Sync',$flags).Invoke($null,$a)){throw "Fixture check $i failed"}
}
$a[2]='invalid'
if($bridge.GetMethod('Sync',$flags).Invoke($null,$a)){throw 'Incorrect endpoint accepted'}
'PASS endpoint validation'
