@echo off
rem Autostart beim Anmelden an Windows (Verknuepfung im Autostart-Ordner: bxai-server.vbs).
rem Startet bxai.one mit start-server.bat in einem minimierten Fenster - aber nur, wenn noch nichts auf
rem Port 3000 lauscht (sonst wuerde ein zweiter Server staendig mit "Port belegt" neu starten).
rem Lauschend = Gegenstelle 0.0.0.0:0 (so unabhaengig von der Sprache: LISTENING / ABHOEREN).
"%SystemRoot%\System32\netstat.exe" -ano -p tcp | "%SystemRoot%\System32\findstr.exe" /r /c:"127\.0\.0\.1:3000  *0\.0\.0\.0:0 " > nul && exit /b 0
start "bxai.one Server" /min "%ComSpec%" /c "%~dp0start-server.bat"
