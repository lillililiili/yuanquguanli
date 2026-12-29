@echo off
setlocal
cd /d "%~dp0"
title Smart Park - Frontend
set "PARK_URL=http://127.0.0.1:4173/"
where.exe node.exe >nul 2>&1
if errorlevel 1 (
  echo Please install Node.js 22 or 24 with npm, then try again.
  pause
  exit /b 1
)
node -e "fetch(process.env.PARK_URL,{signal:AbortSignal.timeout(1800)}).then(r=>r.text()).then(html=>process.exit(html.includes('/@vite/client')&&html.includes('/src/main.jsx')&&html.includes('\u6570\u667a\u56ed\u533a\u7ba1\u63a7\u5e73\u53f0')?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
  echo Smart Park is already running at %PARK_URL%
  if /I not "%BROWSER%"=="none" start "" "%PARK_URL%#/home"
  exit /b 0
)
if not exist "node_modules\vite\bin\vite.js" (
  call npm.cmd ci --no-fund --no-audit
  if errorlevel 1 goto :failed
)
echo Starting Smart Park at %PARK_URL%
echo Keep this window open. Press Ctrl+C to stop.
call npm.cmd run dev -- --host 127.0.0.1 --port 4173 --strictPort --open
if errorlevel 1 goto :failed
exit /b 0
:failed
echo Could not start Smart Park. Check the error above and port 4173.
pause
exit /b 1
