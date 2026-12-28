@echo off
cd /d "%~dp0"
where python >nul 2>nul || (echo Photo Coach needs Python. Get it from https://www.python.org/downloads/ and try again. & pause & exit /b 1)
start "Photo Coach (close this window to stop)" /min python -m http.server 5288 --bind 127.0.0.1
ping -n 3 127.0.0.1 >nul
start "" http://127.0.0.1:5288/
