param(
    [string]$InstallDirectory = (Join-Path $env:LOCALAPPDATA 'Programs\Worktimer'),
    [string]$DesktopDirectory = ([Environment]::GetFolderPath('Desktop')),
    [string]$StartMenuDirectory = ([Environment]::GetFolderPath('Programs')),
    [switch]$NoLaunch
)
$ErrorActionPreference = 'Stop'
$source = Join-Path $PSScriptRoot 'Worktimer'
$destination = $InstallDirectory
if (Get-Process -Name Worktimer -ErrorAction SilentlyContinue) {
    throw 'Close Worktimer and try the installer again.'
}
New-Item -ItemType Directory -Force -Path $destination | Out-Null
Get-ChildItem -LiteralPath $source | Copy-Item -Destination $destination -Recurse -Force

$shell = New-Object -ComObject WScript.Shell
$desktop = $shell.CreateShortcut((Join-Path $DesktopDirectory 'Worktimer.lnk'))
$desktop.TargetPath = Join-Path $destination 'Worktimer.exe'
$desktop.WorkingDirectory = $destination
$desktop.Save()
$startMenu = Join-Path $StartMenuDirectory 'Worktimer.lnk'
$shortcut = $shell.CreateShortcut($startMenu)
$shortcut.TargetPath = $desktop.TargetPath
$shortcut.WorkingDirectory = $destination
$shortcut.Save()
Write-Host 'Worktimer is installed. Use the shortcut on your desktop.'
if (-not $NoLaunch) { Start-Process -FilePath $desktop.TargetPath -WorkingDirectory $destination }
