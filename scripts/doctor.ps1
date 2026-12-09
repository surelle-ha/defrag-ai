$ErrorActionPreference = 'Continue'
Write-Output 'Defrag AI Windows prerequisite check'
foreach ($tool in @('node', 'pnpm', 'rustc', 'cargo', 'git')) {
    if (Get-Command $tool -ErrorAction SilentlyContinue) { & $tool --version }
    else { Write-Output "MISSING: $tool (see README.md)" }
}
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
if (Test-Path -LiteralPath $vswhere) {
    $installation = & $vswhere -latest -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
    if ($installation) { Write-Output "MSVC C++ tools: $installation" }
    else { Write-Output 'MISSING: Visual Studio Desktop development with C++ workload' }
} else { Write-Output 'MISSING: Visual Studio Build Tools' }
# WebView registrations vary by install; the native app is the definitive launch check.
$wvFiles = Get-ChildItem -Path "${env:ProgramFiles(x86)}\Microsoft\EdgeWebView\Application\*\msedgewebview2.exe" -ErrorAction SilentlyContinue
if ($wvFiles) { Write-Output 'WebView2 Runtime: installed' } else { Write-Output 'WebView2: not found in standard machine location; launch app to check user installation' }
$runtime = Join-Path (Split-Path -Parent $PSScriptRoot) 'src-tauri\runtime\llama-server.exe'
if (Test-Path -LiteralPath $runtime) { & $runtime --version } else { Write-Output 'Runtime not downloaded yet: run pnpm ai:setup' }
$modelDir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'com.defragai.desktop\models'
$files = Get-ChildItem -Path "$modelDir\*.gguf" -ErrorAction SilentlyContinue
if ($files) { $files | ForEach-Object { Write-Output "Model: $($_.Name) ($([Math]::Round($_.Length / 1MB)) MB)" } }
else { Write-Output 'No models downloaded: run pnpm ai:setup' }
