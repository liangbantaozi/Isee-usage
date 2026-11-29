[CmdletBinding()]
param(
    [string]$Version = "",
    [string]$OutputDir = "release",
    [string]$TargetDir = ""
)

Set-StrictMode -Version Latest
$ErrorActionPreference = "Stop"

$repoRoot = Split-Path -Parent $PSScriptRoot

function Resolve-AppVersion {
    param([string]$InputVersion)

    $resolved = $InputVersion.Trim()
    if ([string]::IsNullOrWhiteSpace($resolved)) {
        $tauriConfPath = Join-Path $repoRoot "apps\desktop-tauri\src-tauri\tauri.conf.json"
        if (Test-Path -LiteralPath $tauriConfPath) {
            $tauriConf = Get-Content -LiteralPath $tauriConfPath -Raw -Encoding UTF8 | ConvertFrom-Json
            if ($tauriConf.version) {
                $resolved = [string]$tauriConf.version
            }
        }
    }

    if ([string]::IsNullOrWhiteSpace($resolved)) {
        throw "Unable to determine release version. Pass -Version explicitly."
    }

    $resolved = $resolved -replace '^[vV]', ''
    if ([string]::IsNullOrWhiteSpace($resolved)) {
        throw "Normalized version is empty after stripping leading 'v'."
    }

    return $resolved
}

function Find-ReleaseExecutable {
    param([string]$ExplicitTargetDir)

    $candidateTargetDirs = New-Object System.Collections.Generic.List[string]
    if (-not [string]::IsNullOrWhiteSpace($ExplicitTargetDir)) {
        $candidateTargetDirs.Add($ExplicitTargetDir)
    }
    if (-not [string]::IsNullOrWhiteSpace($env:CARGO_TARGET_DIR)) {
        $candidateTargetDirs.Add($env:CARGO_TARGET_DIR)
    }
    $candidateTargetDirs.Add((Join-Path $repoRoot "target"))
    $candidateTargetDirs.Add((Join-Path $repoRoot "apps\desktop-tauri\src-tauri\target"))

    $exeNames = @(
        "IseeUsage.exe",
        "iseeusage.exe",
        "codexbar-desktop-tauri.exe"
    )

    $checkedPaths = New-Object System.Collections.Generic.List[string]
    foreach ($dir in ($candidateTargetDirs | Select-Object -Unique)) {
        $releaseDir = Join-Path $dir "release"
        foreach ($exeName in $exeNames) {
            $candidate = Join-Path $releaseDir $exeName
            $checkedPaths.Add($candidate)
            if (Test-Path -LiteralPath $candidate -PathType Leaf) {
                return (Resolve-Path -LiteralPath $candidate).Path
            }
        }
    }

    $checkedSummary = ($checkedPaths | ForEach-Object { "  - $_" }) -join [Environment]::NewLine
    throw "Could not find Tauri release executable. Checked:`n$checkedSummary"
}

$normalizedVersion = Resolve-AppVersion -InputVersion $Version
$sourceExe = Find-ReleaseExecutable -ExplicitTargetDir $TargetDir

$resolvedOutputDir = if ([System.IO.Path]::IsPathRooted($OutputDir)) {
    $OutputDir
} else {
    Join-Path $repoRoot $OutputDir
}

if (-not (Test-Path -LiteralPath $resolvedOutputDir)) {
    New-Item -ItemType Directory -Path $resolvedOutputDir -Force | Out-Null
}

$artifactName = "IseeUsage-$normalizedVersion-windows-x64-portable.exe"
$artifactPath = Join-Path $resolvedOutputDir $artifactName
$sha256Path = "$artifactPath.sha256"

Copy-Item -LiteralPath $sourceExe -Destination $artifactPath -Force

$hash = (Get-FileHash -LiteralPath $artifactPath -Algorithm SHA256).Hash.ToLowerInvariant()
$sha256Line = "$hash  $artifactName`n"

$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($sha256Path, $sha256Line, $utf8NoBom)

Write-Host "Packaged portable executable:"
Write-Host "  Source : $sourceExe"
Write-Host "  Output : $artifactPath"
Write-Host "  SHA256 : $hash"
Write-Host "  Digest : $sha256Path"
