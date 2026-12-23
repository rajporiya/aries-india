@echo off
cd /d "%~dp0"
echo Stopping any old Aries server on port 8000...
for /f "tokens=5" %%a in ('netstat -ano ^| findstr /R /C:"LISTENING" ^| findstr ":8000 "') do (
  taskkill /F /PID %%a >nul 2>&1
)
timeout /t 1 /nobreak >nul
python backend\server.py --port 8000
pause
