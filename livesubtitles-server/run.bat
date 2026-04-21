@echo off
title LiveSubtitles Server
echo.
echo  =============================================
echo   LiveSubtitles Server v3.0  (local Whisper)
echo  =============================================
echo.
echo  Starting on http://localhost:8765
echo  Close this window to stop the server.
echo.

cd /d "%~dp0"
python server.py

if errorlevel 1 (
  echo.
  echo  ERROR: verify that Python is installed and dependencies are installed.
  echo  Run install.bat to install them.
  pause
)
