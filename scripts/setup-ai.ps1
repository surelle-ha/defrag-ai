param([string]$Model = 'qwen3:0.6b', [switch]$RuntimeOnly, [switch]$Gpu)
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
function Get-Sha256([string]$Path) {
    # Use .NET directly: hosted Windows shells may not expose Get-FileHash.
    $stream = [IO.File]::OpenRead($Path)
    $algorithm = [Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($algorithm.ComputeHash($stream)).Replace('-', '').ToLowerInvariant() }
    finally { $algorithm.Dispose(); $stream.Dispose() }
}
function Expand-RuntimeArchive([string]$ArchivePath, [string]$Destination) {
    # Avoid loading a PowerShell 7 Archive module into Windows PowerShell 5.1.
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    $root = [IO.Path]::GetFullPath($Destination)
    $prefix = $root.TrimEnd([IO.Path]::DirectorySeparatorChar) + [IO.Path]::DirectorySeparatorChar
    $zip = [IO.Compression.ZipFile]::OpenRead($ArchivePath)
    try {
        foreach ($entry in $zip.Entries) {
            $targetPath = [IO.Path]::GetFullPath([IO.Path]::Combine($root, $entry.FullName))
            if (!$targetPath.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid runtime archive path.' }
            if (!$entry.Name) { [IO.Directory]::CreateDirectory($targetPath) | Out-Null }
            else {
                [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($targetPath)) | Out-Null
                [IO.Compression.ZipFileExtensions]::ExtractToFile($entry, $targetPath, $true)
            }
        }
    } finally { $zip.Dispose() }
}
$projectRoot = Split-Path -Parent $PSScriptRoot
$runtimeDir = Join-Path $projectRoot 'src-tauri\runtime'
$cacheDir = Join-Path $projectRoot 'work\downloads'
New-Item -ItemType Directory -Force -Path $runtimeDir, $cacheDir | Out-Null

# Pinned official Windows CPU release. No Python, CUDA, HF token, or Ollama needed.
$runtimeTag = 'b12977'
$runtimeHash = '1c61e1b217253870cd32b1f8b066c8d9873776b30a3f26720f33468361dd78f8'
$backend = 'cpu'
if ($Gpu) {
    $backend = 'vulkan'
    $runtimeHash = '7eb25d19b6279242eadcd6bca45a1ffb2660b7de7fe074014ae6e2dc739c511f'
    $runtimeDir = Join-Path $projectRoot 'src-tauri\runtime-vulkan'
    New-Item -ItemType Directory -Force -Path $runtimeDir | Out-Null
}
$archive = Join-Path $cacheDir "llama-$runtimeTag-win-$backend-x64.zip"
if (!(Test-Path (Join-Path $runtimeDir 'llama-server.exe'))) {
    Write-Output "Downloading llama.cpp Windows $backend runtime..."
    if (!(Test-Path -LiteralPath $archive)) {
        & curl.exe --fail --location --retry 3 --output $archive "https://github.com/ggml-org/llama.cpp/releases/download/$runtimeTag/llama-$runtimeTag-bin-win-$backend-x64.zip"
        if ($LASTEXITCODE -ne 0) { throw 'Runtime download failed. Re-run pnpm ai:setup.' }
    }
    if ((Get-Sha256 $archive) -ne $runtimeHash) {
        Remove-Item -LiteralPath $archive
        throw 'Runtime checksum mismatch. Re-run pnpm ai:setup to download again.'
    }
    Expand-RuntimeArchive $archive $runtimeDir
    if (!(Test-Path (Join-Path $runtimeDir 'llama-server.exe'))) { throw 'Runtime archive layout changed.' }
}
if (!(Test-Path (Join-Path $runtimeDir 'LICENSE-llama.cpp'))) {
    & curl.exe --fail --location --retry 3 --silent --show-error --output (Join-Path $runtimeDir 'LICENSE-llama.cpp') "https://raw.githubusercontent.com/ggml-org/llama.cpp/$runtimeTag/LICENSE"
    if ($LASTEXITCODE -ne 0) { throw 'Could not download the runtime license. Retry setup.' }
}
& (Join-Path $runtimeDir 'llama-server.exe') --version
if ($LASTEXITCODE -ne 0) { throw 'llama.cpp could not start. Install Microsoft Visual C++ 2015-2022 Redistributable x64.' }
if ($RuntimeOnly) { Write-Output 'llama.cpp runtime ready.'; exit 0 }

$catalog = Get-Content -LiteralPath (Join-Path $projectRoot 'models.json') -Raw -Encoding UTF8 | ConvertFrom-Json
$entry = $catalog | Where-Object id -EQ $Model
if (!$entry) { throw "Unknown model '$Model'. Choose one of: $($catalog.id -join ', ')" }
$modelLabel = $entry.label
$assets = @($entry)
if ($entry.projection) {
    $assets += [PSCustomObject]@{ file=$entry.projection.file; size=$entry.projection.size; sha256=$entry.projection.sha256; repo=$entry.repo; revision=$entry.revision; label="$modelLabel image adapter" }
}
foreach ($entry in $assets) {
$modelDir = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'com.defragai.desktop\models'
New-Item -ItemType Directory -Force -Path $modelDir | Out-Null
$target = Join-Path $modelDir $entry.file
$partial = "$target.part"
if (!(Test-Path -LiteralPath $target)) {
    Write-Output "Downloading $($entry.label) from the model library ($([Math]::Round($entry.size / 1MB)) MB)..."
    if ((Test-Path -LiteralPath $partial) -and (Get-Item -LiteralPath $partial).Length -gt $entry.size) { Remove-Item -LiteralPath $partial }
    if (!(Test-Path -LiteralPath $partial) -or (Get-Item -LiteralPath $partial).Length -lt $entry.size) {
        & curl.exe --fail --location --retry 3 --continue-at - --output $partial "https://huggingface.co/$($entry.repo)/resolve/$($entry.revision)/$($entry.file)"
        if ($LASTEXITCODE -ne 0) { throw 'Model download interrupted. Re-run pnpm ai:setup to resume.' }
    }
    if ((Get-Sha256 $partial) -ne $entry.sha256) {
        Remove-Item -LiteralPath $partial
        throw 'Model checksum mismatch. Re-run to download a clean copy.'
    }
    Move-Item -LiteralPath $partial -Destination $target
} elseif ((Get-Sha256 $target) -ne $entry.sha256) {
    throw "Existing model failed verification: $target"
}
[IO.File]::WriteAllText("$target.verified", $entry.sha256)
}
Write-Output "Ready: $modelLabel. Run pnpm desktop."
