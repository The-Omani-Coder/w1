@echo off
setlocal EnableExtensions
REM ============================================================
REM  WATEEN AI - One-click start (Windows)
REM  Double-click this file. Close this window to stop WATEEN.
REM ============================================================
cd /d "%~dp0"
title WATEEN AI
chcp 65001 >nul 2>nul

where node >nul 2>nul
if errorlevel 1 (
  echo.
  echo  [ERROR] Node.js is not installed on this computer.
  echo.
  echo  WATEEN needs Node.js version 22.13 or newer - free download:
  echo      https://nodejs.org   ^(choose the "LTS" version^)
  echo.
  echo  The download page will open now. Install Node.js, then
  echo  double-click START_WATEEN.bat again.
  echo.
  start "" "https://nodejs.org/en/download"
  pause
  exit /b 1
)

node "%~dp0scripts\start-wateen.mjs"
set "WATEEN_EXIT=%ERRORLEVEL%"
if not "%WATEEN_EXIT%"=="0" (
  echo.
  echo  WATEEN stopped because of the error shown above.
  echo  See START_HERE.md for help.
  pause
)
exit /b %WATEEN_EXIT%
