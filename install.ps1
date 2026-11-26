# Copies the desktop plugin, terminal skins and dashboard themes into your Hermes folder.
# It does not change any Hermes setting.
param([string]$HermesHome = $(if ($env:HERMES_HOME) { $env:HERMES_HOME } else { Join-Path $env:LOCALAPPDATA 'hermes' }))
$ErrorActionPreference = 'Stop'
$dist = Join-Path $PSScriptRoot 'dist'
if (-not (Test-Path -LiteralPath $HermesHome -PathType Container)) { throw "Hermes folder not found: $HermesHome" }

function Install-Folder([string]$From, [string]$To) {
    # the folder must exist first, or a multi-file copy writes a single file with its name
    if (Test-Path -LiteralPath $To -PathType Leaf) { throw "Expected a folder but found a file: $To" }
    New-Item -ItemType Directory -Force -Path $To | Out-Null
    Copy-Item -Path (Join-Path $From '*.yaml') -Destination $To -Force
}

$plugin = Join-Path $HermesHome 'desktop-plugins\scp-foundation'
New-Item -ItemType Directory -Force -Path $plugin | Out-Null
$target = Join-Path $plugin 'plugin.js'
if (Test-Path -LiteralPath $target) {
    Copy-Item -LiteralPath $target -Destination "$target.$(Get-Date -Format 'yyyyMMdd-HHmmss').bak"
}
Copy-Item -LiteralPath (Join-Path $dist 'plugin.js') -Destination $target -Force
Install-Folder (Join-Path $dist 'skins') (Join-Path $HermesHome 'skins')
Install-Folder (Join-Path $dist 'dashboard-themes') (Join-Path $HermesHome 'dashboard-themes')

"Installed into $HermesHome"
"Terminal skin:  hermes skin use scp-term-foundation"
"Dashboard:      pick an SCP theme in the dashboard theme switcher"
