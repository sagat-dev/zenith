@echo off
cd /d "%~dp0"
echo Compilando o Zenith...
call npx electron-vite build >nul 2>&1
start "" "%~dp0node_modules\electron\dist\electron.exe" .
