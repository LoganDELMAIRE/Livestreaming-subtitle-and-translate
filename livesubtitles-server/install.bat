@echo off
title LiveSubtitles - Installation
echo.
echo  =============================================
echo   LiveSubtitles - Installing dependencies
echo  =============================================
echo.

cd /d "%~dp0"

echo [1/3] Installing Python packages...
pip install -r requirements.txt
if errorlevel 1 (
  echo ERROR during pip installation.
  pause
  exit /b 1
)

echo.
echo [2/3] Downloading Whisper large-v3 model (first launch)...
echo  (This download may take several minutes depending on your connection ~3GB)
python -c "from faster_whisper import WhisperModel; WhisperModel('large-v3', device='cpu', compute_type='int8'); print('Model large-v3 downloaded.')" 2>nul
if errorlevel 1 (
  echo Note: the model will be downloaded at the first server startup.
)

echo.
echo [3/3] Downloading base ArgosTranslate pairs (en/fr, fr/en, en/es)...
python -c "
import argostranslate.package
argostranslate.package.update_package_index()
pkgs = argostranslate.package.get_available_packages()
for pair in [('en','fr'),('fr','en'),('en','es'),('es','en'),('en','de'),('de','en')]:
    p = next((x for x in pkgs if x.from_code==pair[0] and x.to_code==pair[1]), None)
    if p:
        print(f'Installation {pair[0]}->{pair[1]}...')
        argostranslate.package.install_from_path(p.download())
print('ArgosTranslate pairs installed.')
" 2>nul

echo.
echo  =============================================
echo   Installation complete!
echo   Run run.bat to start the server.
echo  =============================================
echo.
pause
