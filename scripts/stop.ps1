<#
.SYNOPSIS
  Stops ArborGIS: the API (backend) and the web app (frontend).

.DESCRIPTION
  Easiest: double-click "Stop ArborGIS.bat" (closing the "ArborGIS" window works too).
  Works no matter how ArborGIS was started (Start ArborGIS.bat or npm run dev). Only ArborGIS is stopped -
  other programs that happen to use the same ports are never touched.

.PARAMETER ApiPort
  Port of the API. Default: PORT in backend\.env, otherwise 3000.
.PARAMETER WebPort
  Port of the web app. Default: 5173.
#>
param(
  [int]$ApiPort = 0,
  [int]$WebPort = 5173
)

$ErrorActionPreference = 'Continue'
. (Join-Path $PSScriptRoot 'common.ps1')
if (-not $ApiPort) { $ApiPort = Get-ApiPort }

$result = Stop-ArborGis $ApiPort $WebPort
Write-Host ''
if ($result.StillBusy.Count -gt 0) {
  Write-Host "  ArborGIS could not be stopped completely (port $($result.StillBusy -join ', ') is still in use)." -ForegroundColor Yellow
  exit 1
}
if ($result.Stopped -gt 0) {
  Write-Host '  ArborGIS has stopped.' -ForegroundColor Green
} else {
  Write-Host '  ArborGIS is not running.' -ForegroundColor Green
}
exit 0
