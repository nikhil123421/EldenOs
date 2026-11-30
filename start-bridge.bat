@echo off
title EldenOS Windows Bridge
cd /d "%~dp0"
if exist "backend\.venv\Scripts\python.exe" (
    "backend\.venv\Scripts\python.exe" "tools\windows_bridge.py"
) else (
    python "tools\windows_bridge.py"
)
pause
