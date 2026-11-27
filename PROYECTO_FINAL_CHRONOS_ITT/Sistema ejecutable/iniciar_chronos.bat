@echo off
REM Lanzador de Chronos ITT. Ejecutar desde la carpeta del proyecto (donde estan main.py e index.html).
cd /d "%~dp0"
call .venv\Scripts\activate
start "Chronos - API (8000)" cmd /k uvicorn main:app --reload --host 0.0.0.0 --port 8000
start "Chronos - Pagina (8080)" cmd /k python -m http.server 8080
start "Chronos - Tunel HTTPS" cmd /k .\cloudflared.exe tunnel --url http://localhost:8080
echo.
echo Busca en la ventana "Tunel HTTPS" la direccion https://...trycloudflare.com y compartela con los usuarios.
pause
