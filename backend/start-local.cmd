@echo off
rem Starts the local backup demo: backend on 8787, web app on 5173.
cd /d "%~dp0"
if not exist .venv\Scripts\python.exe py -3.12 -m venv .venv || exit /b 1
.venv\Scripts\python -m pip install -q --disable-pip-version-check -r local\requirements.txt || exit /b 1
if not exist frontend\node_modules call npm --prefix frontend ci || exit /b 1
start "Night Patrol local backend" .venv\Scripts\python local\server.py
call npm --prefix frontend run dev:local
