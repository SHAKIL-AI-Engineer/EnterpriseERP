@echo off
REM Run Enterprise ERP core services in WATCH mode (live reload):
REM web 3000, Platform.Host 5000, PunchDataService 5050, ImportExportService 8060.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-watch.ps1" %*
