@echo off
cd /d "%~dp0"
if not exist "node_modules\electron\dist\electron.exe" (
  node "node_modules\electron\install.js"
)
if not exist "dist\index.html" (
  call npm run build
)
if not exist "dist-electron\main\index.js" (
  call npm run build:electron
)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0"
