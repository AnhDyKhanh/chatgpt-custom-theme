param([ValidateSet('install','uninstall')][string]$Action)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$launcher = Join-Path $root 'chatgpt-theme.cmd'
$programs = [Environment]::GetFolderPath('Programs')
$link = Join-Path $programs 'ChatGPT Custom Theme.lnk'
$shortcut = (New-Object -ComObject WScript.Shell).CreateShortcut($link)
if (Test-Path -LiteralPath $link) {
    if ($shortcut.TargetPath -ne $launcher -or $shortcut.Arguments -ne '--start') {
        throw "Shortcut already belongs to another launcher: $link"
    }
    if ($Action -eq 'uninstall') { Remove-Item -LiteralPath $link }
} elseif ($Action -eq 'install') {
    $shortcut.TargetPath = $launcher
    $shortcut.Arguments = '--start'
    $shortcut.WorkingDirectory = $root
    $shortcut.WindowStyle = 7
    $shortcut.Save()
}
