@echo off
cd /d %~dp0..
rem === Local Bambu Studio path (only needed if NOT using Superslice) ===
set BAMBU_BIN=C:\Program Files\Bambu Studio\bambu-studio.exe
rem === OR use Superslice cloud slicer: uncomment and paste key ===
rem set SUPERSLICE_API_KEY=sk_live_xxx
if not exist node_modules call npm install
npm start
pause
