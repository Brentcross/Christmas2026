<#
.SYNOPSIS
  Copies a file from this computer into the Christmas2026 project, commits it and pushes it to GitHub.

.EXAMPLE
  .\add-file.ps1 -FilePath "C:\Users\me\Videos\ChristmasSong.mp4"
  # -> for-unto-us/media/opening.mp4 on main; GitHub Pages redeploys the site in a minute or two.

.EXAMPLE
  .\add-file.ps1 -FilePath "D:\clips\intro.mp4" -Target "for-unto-us/media/intro.mp4" -Message "Add the intro clip"

.NOTES
  Needs Git for Windows (https://git-scm.com/download/win), signed in to GitHub (Git asks the first time you push).
  GitHub refuses files over 100 MB.
#>
param(
  [Parameter(Mandatory = $true)] [string] $FilePath,                         # the file on this computer, full path
  [string] $Target   = 'for-unto-us/media/opening.mp4',                       # where it goes in the project
  [string] $RepoPath = (Join-Path $HOME 'Christmas2026'),                     # your copy of the project (cloned if missing)
  [string] $RepoUrl  = 'https://github.com/Brentcross/Christmas2026.git',
  [string] $Branch   = 'main',
  [string] $Message  = ''
)
$ErrorActionPreference = 'Stop'
function Git { & git @args; if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') failed (exit $LASTEXITCODE)" } }

if (-not (Get-Command git -ErrorAction SilentlyContinue)) { throw 'Git is not installed. Get it from https://git-scm.com/download/win and run this again.' }
$src = Get-Item -LiteralPath $FilePath                                       # throws if the file isn't there
$mb = [math]::Round($src.Length / 1MB, 1)
if ($src.Length -ge 100MB) { throw "$($src.Name) is $mb MB. GitHub refuses files of 100 MB or more: shrink it first." }

if (-not (Test-Path -LiteralPath (Join-Path $RepoPath '.git'))) {
  Write-Host "Cloning the project into $RepoPath ..."
  Git clone $RepoUrl $RepoPath
}
Set-Location -LiteralPath $RepoPath
Git fetch origin $Branch
Git checkout $Branch
Git pull --ff-only origin $Branch

$dest = Join-Path $RepoPath ($Target -replace '/', '\')
New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
Copy-Item -LiteralPath $src.FullName -Destination $dest -Force
Write-Host "Copied $($src.Name) ($mb MB) to $Target"

Git add -- $Target
& git diff --cached --quiet -- $Target
if ($LASTEXITCODE -eq 0) { Write-Host 'That file is already in the project, unchanged. Nothing to push.'; return }
if (-not $Message) { $Message = "Add $Target" }
Git commit -m $Message -- $Target
Git push origin $Branch
Write-Host "Pushed to $Branch. The site redeploys in a minute or two: https://github.com/Brentcross/Christmas2026/actions"
