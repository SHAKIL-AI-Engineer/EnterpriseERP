@echo off
REM Start Enterprise ERP core ports only: web 3000, Platform.Host 5000,
REM PunchDataService 5050, ImportExportService 8060.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0run-ports.ps1" %*
