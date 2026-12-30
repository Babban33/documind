# Uses the packaged application while the firewall blocks it, and reads from the event logs of
# Windows what its processes tried to reach. Needs an administrator. Changes the audit settings and
# the firewall while it runs, and sets them back.
#
# Usage: npm run pack; npm run models:fetch -- llm-small embedding; scripts/verify-offline-windows.ps1
$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')

$program = (Resolve-Path 'release/win-unpacked/DocuMind.exe').Path
# Not in the temporary folder, whose path can have a short form that the firewall refuses.
$control = Join-Path (Resolve-Path 'release').Path 'offline-control.exe'
$ruleGroup = 'DocuMind offline test'
# Names of audit settings depend on the language of Windows, their identifiers do not.
$connections = '{0CCE9226-69AE-11D9-BED3-505054503030}'
$processes = '{0CCE922B-69AE-11D9-BED3-505054503030}'
$auditBackup = Join-Path $env:TEMP 'documind-audit.csv'
$nameLog = 'Microsoft-Windows-DNS-Client/Operational'

function Get-Fields($Event) {
  $fields = @{ Id = $Event.Id }
  foreach ($item in ([xml]$Event.ToXml()).Event.EventData.Data) { $fields[$item.Name] = $item.'#text' }
  $fields
}

# What the processes of one program did after a moment: connections, and names they looked up.
function Get-Attempts($Path, $Since) {
  $name = '\' + (Split-Path $Path -Leaf)
  $security = Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = 4688, 5156, 5157; StartTime = $Since } -ErrorAction SilentlyContinue |
    ForEach-Object { Get-Fields $_ }
  $ids = @($security | Where-Object { $_.Id -eq 4688 -and $_.NewProcessName -like "*$name" } | ForEach-Object { [int]$_.NewProcessId })
  $own = @($security | Where-Object { $_.Id -ne 4688 -and $_.Application -like "*$name" })
  $names = @(Get-WinEvent -FilterHashtable @{ LogName = $nameLog; StartTime = $Since } -ErrorAction SilentlyContinue |
      Where-Object { $ids -contains $_.ProcessId } | ForEach-Object { (Get-Fields $_).QueryName } | Where-Object { $_ } | Sort-Object -Unique)
  @{
    Processes = $ids.Count
    Local     = @($own | Where-Object { $_.DestAddress -match '^(127\.|::1$)' }).Count
    Remote    = @($own | Where-Object { $_.DestAddress -notmatch '^(127\.|::1$)' } |
        ForEach-Object { "$($_.DestAddress):$($_.DestPort) protocol $($_.Protocol), event $($_.Id)" } | Sort-Object -Unique)
    Names     = $names
  }
}

auditpol /backup /file:$auditBackup | Out-Null
$nameLogWasOn = (Get-WinEvent -ListLog $nameLog).IsEnabled
$securityLogSize = (Get-WinEvent -ListLog Security).MaximumSizeInBytes
try {
  auditpol /set /subcategory:$connections /success:enable /failure:enable | Out-Null
  auditpol /set /subcategory:$processes /success:enable | Out-Null
  wevtutil set-log $nameLog /enabled:true /quiet:true
  wevtutil set-log Security "/maxsize:$([Math]::Max($securityLogSize, 256MB))"
  Copy-Item "$env:SystemRoot\System32\curl.exe" $control -Force
  foreach ($path in $program, $control) {
    New-NetFirewallRule -Group $ruleGroup -DisplayName $ruleGroup -Direction Outbound -Action Block -Program $path | Out-Null
  }

  $start = Get-Date
  & $control --silent --max-time 5 https://example.com/ | Out-Null
  if ($LASTEXITCODE -eq 0) { throw 'The firewall does not block' }
  Start-Sleep 3
  $seen = Get-Attempts $control $start
  Write-Output "Control: curl looked up '$($seen.Names -join ', ')' and tried to reach $($seen.Remote -join '; ')."
  if ($seen.Remote.Count -eq 0 -or $seen.Names.Count -eq 0) { throw 'Attempts are not recorded' }

  $start = Get-Date
  npm run test:packaged -- full-flow
  if ($LASTEXITCODE -ne 0) { throw 'The test failed' }
  Start-Sleep 3
  $seen = Get-Attempts $program $start
  Write-Output "The application started $($seen.Processes) processes. They looked up $($seen.Names.Count) names and tried to reach $($seen.Remote.Count) addresses. $($seen.Local) connections stayed on this computer, from the test that controls the window."
  if ($seen.Processes -lt 6) { throw 'Not all processes were recorded' }
  if ($seen.Remote.Count + $seen.Names.Count -gt 0) {
    throw "The application tried to use the network: $(($seen.Remote + $seen.Names) -join '; ')"
  }
} finally {
  Remove-NetFirewallRule -Group $ruleGroup -ErrorAction SilentlyContinue
  auditpol /restore /file:$auditBackup | Out-Null
  wevtutil set-log $nameLog "/enabled:$($nameLogWasOn.ToString().ToLower())" /quiet:true
  wevtutil set-log Security "/maxsize:$securityLogSize"
  Remove-Item $control, $auditBackup -ErrorAction SilentlyContinue
}
