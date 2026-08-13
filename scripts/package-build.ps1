$ErrorActionPreference = 'Stop'

$projectRoot = [System.IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..'))
$distPath = Join-Path $projectRoot 'dist'
$temporaryDirectory = Join-Path $projectRoot '.tmp\release-packages'
$destinationDirectory = [System.IO.Path]::GetFullPath('D:\LAN Sharing\www\musk-4')
$temporaryArchivePath = $null

Push-Location $projectRoot
try {
  $versionScriptPath = Join-Path $projectRoot 'scripts\update-release-version.mjs'
  $versionOutput = & node $versionScriptPath
  if ($LASTEXITCODE -ne 0) {
    throw "Release version update failed with exit code $LASTEXITCODE."
  }

  $releaseVersion = ([string]($versionOutput | Select-Object -Last 1)).Trim()
  if ($releaseVersion -notmatch '^v\d{8}\.[1-9]\d*$') {
    throw "Release version update returned an invalid value: $releaseVersion"
  }
  Write-Host "Release version: $releaseVersion"

  & pnpm run build
  if ($LASTEXITCODE -ne 0) {
    throw "Production build failed with exit code $LASTEXITCODE."
  }

  $distIndexPath = Join-Path $distPath 'index.html'
  if (-not (Test-Path -LiteralPath $distIndexPath -PathType Leaf)) {
    throw "Build output is incomplete: $distIndexPath was not found."
  }

  $distVersionPath = Join-Path $distPath 'version.json'
  if (-not (Test-Path -LiteralPath $distVersionPath -PathType Leaf)) {
    throw "Build output is incomplete: $distVersionPath was not found."
  }
  $distVersion = (Get-Content -LiteralPath $distVersionPath -Raw | ConvertFrom-Json).version
  if ($distVersion -ne $releaseVersion) {
    throw "Build version mismatch: expected $releaseVersion, received $distVersion."
  }

  $archiveName = "MuskSwap-$releaseVersion.zip"
  $temporaryArchivePath = Join-Path $temporaryDirectory $archiveName
  $destinationArchivePath = Join-Path $destinationDirectory $archiveName

  New-Item -ItemType Directory -Path $temporaryDirectory -Force | Out-Null
  New-Item -ItemType Directory -Path $destinationDirectory -Force | Out-Null

  if ((Test-Path -LiteralPath $temporaryArchivePath) -or (Test-Path -LiteralPath $destinationArchivePath)) {
    throw "Archive already exists for release version $releaseVersion."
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

    $versionEntry = $archive.GetEntry('version.json')
    if ($null -eq $versionEntry) {
      throw 'Archive verification failed: version.json is not at the ZIP root.'
    }

    $versionStream = $versionEntry.Open()
    $versionReader = [System.IO.StreamReader]::new($versionStream)
    try {
      $archiveVersion = ($versionReader.ReadToEnd() | ConvertFrom-Json).version
      if ($archiveVersion -ne $releaseVersion) {
        throw "Archive version mismatch: expected $releaseVersion, received $archiveVersion."
      }
    }
    finally {
      $versionReader.Dispose()
      $versionStream.Dispose()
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
