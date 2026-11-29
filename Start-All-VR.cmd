@echo off
chcp 65001 >nul
title 第404号档案馆 VR · 4 独立子项目启动控制台
cd /d "%~dp0"
node scripts\launch-all.mjs --open
if errorlevel 1 pause
