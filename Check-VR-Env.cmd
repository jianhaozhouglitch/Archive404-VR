@echo off
chcp 65001 >nul
title 第404号档案馆 VR · 环境与子项目完整性体检
cd /d "%~dp0"
node scripts\check-env.mjs
echo.
pause
