@echo off
chcp 65001 >nul
title 第404号档案馆 VR · Meta Quest USB 联调桥接
cd /d "%~dp0"
node scripts\quest-adb-bridge.mjs --open
echo.
pause
