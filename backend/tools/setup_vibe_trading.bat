@echo off
cd /d "%~dp0"
if not exist "vibe-trading-venv\Scripts\python.exe" (
  echo Creating Vibe-Trading virtual environment...
  python -m venv vibe-trading-venv
)
echo Installing/updating vibe-trading-ai...
vibe-trading-venv\Scripts\python.exe -m pip install --upgrade vibe-trading-ai
if errorlevel 1 (
  echo Install failed.
  pause
  exit /b 1
)
echo Done. Vibe Trading is ready in the Aries admin panel.
pause
