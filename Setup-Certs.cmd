@echo off
chcp 65001 >nul
title 第404号档案馆 VR · 重新生成本地 HTTPS 证书
cd /d "%~dp0"
node scripts\setup-certs.mjs --force
echo.
pause
