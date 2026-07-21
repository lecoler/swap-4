param(
  [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'

$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$distPath = Join-Path $projectRoot 'dist'
$temporaryDirectory = Join-Path $projectRoot '.tmp\release-packages'
$destinationDirectory = [System.IO.Path]::GetFullPath('D:\LAN Sharing\www\musk-4')
$temporaryArchivePath = $null

Push-Location $projectRoot
try {
  if (-not $SkipBuild) {
    $pnpmCommand = Get-Command pnpm.cmd -ErrorAction SilentlyContinue
    if ($null -eq $pnpmCommand) {
      $pnpmCommand = Get-Command pnpm -ErrorAction Stop
    }

    & $pnpmCommand.Source run build
    if ($LASTEXITCODE -ne 0) {
      throw "Build failed with exit code $LASTEXITCODE."
    }
  }

  $distIndexPath = Join-Path $distPath 'index.html'
  if (-not (Test-Path -LiteralPath $distIndexPath -PathType Leaf)) {
    throw "Build output is incomplete: $distIndexPath was not found."
  }

  $timestamp = Get-Date -Format 'yyyyMMdd-HH-mm-ss'
  $archiveName = "musk4-$timestamp.zip"
  $temporaryArchivePath = Join-Path $temporaryDirectory $archiveName
  $destinationArchivePath = Join-Path $destinationDirectory $archiveName

  New-Item -ItemType Directory -Path $temporaryDirectory -Force | Out-Null
  New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null

  if ((Test-Path -LiteralPath $temporaryArchivePath) -or (Test-Path -LiteralPath $destinationArchivePath)) {
    throw "Archive already exists for timestamp $timestamp. Run the command again in a new second."
  }

  Add-Type -AssemblyName System.IO.Compression.FileSystem
  [System.IO.Compression.ZipFile]::CreateFromDirectory(
    $distPath,
    $temporaryArchivePath,
    [System.IO.Compression.CompressionLevel]::Optimal,
    $false
  )

  $archive = [System.IO.Compression.ZipFile]::OpenRead($temporaryArchivePath)
  try {
    if ($null -eq $archive.GetEntry('index.html')) {
      throw 'Archive verification failed: index.html is not at the ZIP root.'
    }
  }
  finally {
    $archive.Dispose()
  }

  Move-Item -LiteralPath $temporaryArchivePath -Destination $destinationArchivePath
  $archiveInfo = Get-Item -LiteralPath $destinationArchivePath
  Write-Host "Package created: $($archiveInfo.FullName) ($($archiveInfo.Length) bytes)"
}
catch {
  if ($null -ne $temporaryArchivePath -and (Test-Path -LiteralPath $temporaryArchivePath -PathType Leaf)) {
    Remove-Item -LiteralPath $temporaryArchivePath -Force
  }
  throw
}
finally {
  Pop-Location
}
