param(
  [string]$AntigravityPath = (Join-Path $env:LOCALAPPDATA 'Programs/antigravity/Antigravity.exe')
)

$ErrorActionPreference = 'Stop'
if (-not (Test-Path -LiteralPath $AntigravityPath -PathType Leaf)) {
    throw "找不到 Antigravity。可通过 -AntigravityPath 指定客户端路径。"
}

$runningAgy = Get-Process -Name Antigravity -ErrorAction SilentlyContinue |
    Where-Object { $_.MainWindowHandle -ne 0 }
if ($runningAgy) {
    Write-Output 'Antigravity 已在运行。如果 ChatFacet 显示等待本机调试接口，请退出客户端后再运行此脚本。'
    exit 0
}

Start-Process -FilePath (Resolve-Path -LiteralPath $AntigravityPath).Path -ArgumentList '--remote-debugging-port=0'
