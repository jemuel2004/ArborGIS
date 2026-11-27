@echo off
rem ArborGIS - starts the backend (API) and the frontend (web app) in this window and opens the browser.
rem Close this window to stop ArborGIS.  Options: -WebPort 5174  -ApiPort 3001  -NoBrowser  -CheckOnly
title ArborGIS
cd /d "%~dp0"
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\start.ps1" %*
if errorlevel 1 (
  echo.
  pause
)
