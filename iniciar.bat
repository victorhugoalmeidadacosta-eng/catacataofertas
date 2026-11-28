@echo off
chcp 65001 >nul
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo O Node.js nao foi encontrado. Instale a versao LTS em https://nodejs.org e rode este arquivo de novo.
  pause
  exit /b 1
)
echo Iniciando a Cata Ofertas... abra http://localhost:3000 no navegador.
echo Para parar, feche esta janela ou aperte Ctrl+C.
node --disable-warning=ExperimentalWarning server/index.js
pause
