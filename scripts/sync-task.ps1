<#
  Keeps local\default-archive.json up to date with WeChat even when no page or server is open,
  by running `npm run sync` (scripts\sync.mjs) from Windows Task Scheduler.

    powershell -ExecutionPolicy Bypass -File scripts\sync-task.ps1                 # install: every hour
    powershell -ExecutionPolicy Bypass -File scripts\sync-task.ps1 -Hours 3        # every 3 hours
    powershell -ExecutionPolicy Bypass -File scripts\sync-task.ps1 -Uninstall      # remove

  Not needed while `npm run share` (scripts\share-autostart.ps1), `npm run dev` or
  `npm run preview` is running: they sync every 30 minutes themselves, and each run skips if
  another one just checked. The task runs as you, only while you are logged on, with no window;
  results go to local\sync.log. It only reads WeChat's files and sends nothing anywhere.
#>
param([switch]$Uninstall, [int]$Hours = 1)

$ErrorActionPreference = 'Stop'
$taskName = 'WeChatLoveStorySync'
$root = Split-Path -Parent $PSScriptRoot

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "已移除计划任务 $taskName"
  return
}

if ($Hours -lt 1) { throw '-Hours 至少为 1' }
$node = (Get-Command node).Source
if (-not (Test-Path (Join-Path $root 'local\default-archive.json'))) {
  Write-Warning '还没有默认档案（local\default-archive.json）：先运行 npm run set-default -- --wechat <联系人>'
}

# conhost --headless runs the console program without flashing a window
$action = New-ScheduledTaskAction -Execute "$env:WINDIR\System32\conhost.exe" `
  -Argument "--headless `"$node`" scripts\sync.mjs" `
  -WorkingDirectory $root
$repeat = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(2) -RepetitionInterval (New-TimeSpan -Hours $Hours)
$logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Minutes 15) -MultipleInstances IgnoreNew -StartWhenAvailable
Register-ScheduledTask -TaskName $taskName -Action $action -Trigger @($repeat, $logon) -Settings $settings `
  -Description 'wechat-love-story: npm run sync, keeps the default archive current' -Force | Out-Null

Write-Host "已安装计划任务 ${taskName}：登录时和之后每 $Hours 小时从本机微信同步一次默认档案"
Write-Host "记录在 local\sync.log；移除：powershell -ExecutionPolicy Bypass -File scripts\sync-task.ps1 -Uninstall"
