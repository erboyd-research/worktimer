@echo off
rem Double-click launcher for Worktimer (starts the app without npm)
start "" "%~dp0node_modules\electron\dist\electron.exe" "%~dp0."
