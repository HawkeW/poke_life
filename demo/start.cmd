@echo off
setlocal
cd /d "%~dp0"
if not exist "node_modules\vite\bin\vite.js" (
  call npm.cmd ci
  if errorlevel 1 goto fail
)
node -e "fetch('http://127.0.0.1:5173/').then(r=>r.text()).then(t=>process.exit(t.includes('Poke Life')?0:1)).catch(()=>process.exit(1))"
if not errorlevel 1 (
  start "" "http://127.0.0.1:5173/"
  exit /b
)
call npm.cmd run dev -- --open
if not errorlevel 1 exit /b
:fail
pause
exit /b 1
