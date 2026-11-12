@echo off
setlocal
cd /d "%~dp0."
node "scripts\ensure-electron.mjs"
if not exist "dist\index.html" (
  call npm run build:renderer
)
if not exist "dist-electron\main\index.js" (
  call npm run build:electron
)
start "" "%~dp0node_modules\electron\dist\electron.exe" "."
