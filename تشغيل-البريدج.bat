@echo off
chcp 65001 >nul
title HERO LIVE - Bridge
cd /d "%~dp0"
echo.
echo  ===================================
echo   HERO LIVE  -  TikTok bridge
echo  ===================================
echo.
if "%~1"=="" (
  set /p USERNAME=اكتب يوزر تيك توك بتاعك (من غير @):
) else (
  set USERNAME=%~1
)
if not exist node_modules (
  echo [*] بنصّب المكتبات اول مرة...
  call npm i tiktok-live-connector ws
)
echo.
echo [*] شغال... افتح http://localhost:8080/?stream
node bridge.mjs %USERNAME% 8080
pause
