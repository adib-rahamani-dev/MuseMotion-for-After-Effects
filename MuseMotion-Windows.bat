@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo ============================================
echo   MuseMotion for After Effects - Windows
echo ============================================
echo.

where node >nul 2>nul
if %ERRORLEVEL% NEQ 0 (
  echo [ERROR] Node.js is not installed!
  echo Please install Node.js 18+ from https://nodejs.org and run this file again.
  pause
  exit /b 1
)

echo Running automatic setup and starting MuseMotion Bridge...
echo.
node scripts\setup.js --start
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo [ERROR] Setup failed. See message above.
  pause
  exit /b 1
)
pause
