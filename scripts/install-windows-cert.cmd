@echo off
chcp 65001 >nul
cd /d "%~dp0.."
echo ============================================================
echo   安装 Archive404 本地 HTTPS 根证书到 Windows 当前用户信任区
echo   （用于 PC 浏览器 / Meta Quest Link 串流零警告访问 HTTPS）
echo ============================================================
if not exist "certs\archive404-rootCA.crt" (
  echo 正在先生成本地 HTTPS 证书...
  node scripts\setup-certs.mjs
)
certutil -user -addstore Root "certs\archive404-rootCA.crt"
echo.
echo 如果上方提示命令成功完成，重启 Chrome / Edge 即可免警告访问 HTTPS 地址。
pause
