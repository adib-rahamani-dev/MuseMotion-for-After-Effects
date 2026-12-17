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

echo Installing CEP panel and starting MuseMotion silently in the background...
echo.
node scripts\install-background.js --dev-unsigned
if %ERRORLEVEL% NEQ 0 (
  echo.
  echo [ERROR] Setup failed. See message above.
  pause
  exit /b 1
)

echo.
echo [OK] MuseMotion is now running silently in the background and set to auto-start with Windows.
echo This window will close automatically in 3 seconds...
timeout /t 3 >nul
exit /b 0
