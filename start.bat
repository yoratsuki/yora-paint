@echo off
cd /d "%~dp0"
start "" "http://localhost:3458"
node server.js
pause
