<#
  Keeps `npm run share` running in the background for a long-term Tailscale Funnel share.

    powershell -ExecutionPolicy Bypass -File scripts\share-autostart.ps1             # install + start
    powershell -ExecutionPolicy Bypass -File scripts\share-autostart.ps1 -Uninstall  # remove + stop

  Installs a per-user scheduled task that starts at logon with no window and restarts the
  share server if it exits. The public address comes from `tailscale funnel --bg 4173`, which
  tailscaled remembers across reboots. Output goes to local\share.log.
#>
param([switch]$Uninstall, [int]$Port = 4173)

$ErrorActionPreference = 'Stop'
$taskName = 'WeChatLoveStoryShare'
$root = Split-Path -Parent $PSScriptRoot

function Stop-ShareServer {
  Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  # the hidden restart loop (its command is base64-encoded) and the node server it started
  Get-CimInstance Win32_Process -Filter "Name = 'powershell.exe' OR Name = 'node.exe'" | Where-Object {
    $cmd = [string]$_.CommandLine
    if ($_.ProcessId -eq $PID) { return $false }
    if ($cmd -match '-EncodedCommand\s+(\S+)') {
      try { $cmd = [Text.Encoding]::Unicode.GetString([Convert]::FromBase64String($Matches[1])) } catch { }
    }
    $cmd -match 'share\.mjs'
  } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }
}

$node = (Get-Command node).Source
$log = Join-Path $root 'local\share.log'
# restart loop: if the server ever exits, start it again after 5 seconds (log written as UTF-8)
$loop = "[Console]::OutputEncoding = [Text.Encoding]::UTF8; Set-Location -LiteralPath '$root'; while (`$true) { & '$node' scripts\share.mjs --no-tunnel 2>&1 | Out-File -LiteralPath '$log' -Append -Encoding utf8; Start-Sleep 5 }"
$encoded = [Convert]::ToBase64String([Text.Encoding]::Unicode.GetBytes($loop))

if ($Uninstall) {
  Stop-ShareServer
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  & tailscale funnel --https=443 off 2>$null
  Write-Host '已移除自启任务并关闭 Funnel'
  return
}

Stop-ShareServer

# conhost --headless runs the console program without opening a window
$action = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\conhost.exe" `
  -Argument "--headless powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand $encoded" `
  -WorkingDirectory $root
$trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -StartWhenAvailable
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Settings $settings `
  -Description 'wechat-love-story: npm run share for Tailscale Funnel' -Force | Out-Null
Start-ScheduledTask -TaskName $taskName

& tailscale funnel --bg $Port
$dns = ((& tailscale status --json | ConvertFrom-Json).Self.DNSName).TrimEnd('.')
$key = (Get-Content (Join-Path $root 'local\share-key.txt') -ErrorAction SilentlyContinue | Select-Object -First 1)
Write-Host "已安装自启任务 $taskName"
if ($key) { Write-Host "分享链接：https://$dns/?key=$key" }
