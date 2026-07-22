@echo off
chcp 65001 >nul
title Regula CRAN - Demonstração
cd /d "%~dp0"
echo.
echo ================================================
echo   REGULA CRAN - DEMONSTRACAO OFFLINE
echo ================================================
echo.
echo O sistema sera aberto em http://localhost:8080
echo Mantenha esta janela aberta enquanto estiver usando.
echo.
where py >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:8080
  py -m http.server 8080
  goto :fim
)
where python >nul 2>nul
if %errorlevel%==0 (
  start "" http://localhost:8080
  python -m http.server 8080
  goto :fim
)
echo Python nao foi encontrado neste computador.
echo Instale o Python ou publique estes arquivos no GitHub Pages/Firebase Hosting.
pause
:fim
