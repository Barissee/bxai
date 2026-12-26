@echo off
rem bxai.one auf dem Server starten (startet nach einem Absturz von selbst neu).
rem Meldungen landen in server.log neben dieser Datei. Ist sie beim (Neu-)Start groesser als etwa 20 MB,
rem wird sie zu server.log.1 (die vorige server.log.1 faellt weg) und es beginnt eine neue.
cd /d "%~dp0"
set PORT=3000
rem Beim ersten Mal nach den eigenen TradingView-Daten fragen
node setup.js
if errorlevel 1 (pause & exit /b 1)
:loop
if exist server.log for %%A in (server.log) do if %%~zA GTR 20000000 move /y server.log server.log.1 > nul
echo [%date% %time%] Start >> server.log
node server.js >> server.log 2>&1
echo [%date% %time%] beendet (Code %errorlevel%), Neustart in 5 s >> server.log
timeout /t 5 /nobreak > nul
goto loop
