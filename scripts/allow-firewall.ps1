# 《第404号档案馆 VR》Windows 防火墙放行脚本
# 放行 4 个独立子项目的 HTTPS (8440-8443) 与 HTTP (8040-8043) 局域网入站端口，供 Meta Quest 通过 Wi-Fi 访问
# 请右键「以管理员身份运行」或通过 PowerShell 管理员终端执行

$RuleName = "Archive404 VR Subprojects (8040-8043, 8440-8443)"
$Ports = @("8040", "8041", "8042", "8043", "8440", "8441", "8442", "8443")

Write-Host "============================================================" -ForegroundColor Cyan
Write-Host "  正在配置 Windows 防火墙入站规则：$RuleName" -ForegroundColor Cyan
Write-Host "============================================================" -ForegroundColor Cyan

$isAdmin = ([Security.Principal.WindowsPrincipal] [Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)
if (-not $isAdmin) {
    Write-Host "[提示] 当前非管理员权限，正在请求 UAC 提权..." -ForegroundColor Yellow
    Start-Process powershell -Verb RunAs -ArgumentList "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`""
    exit
}

Get-NetFirewallRule -DisplayName $RuleName -ErrorAction SilentlyContinue | Remove-NetFirewallRule -ErrorAction SilentlyContinue
New-NetFirewallRule -DisplayName $RuleName -Direction Inbound -Protocol TCP -LocalPort $Ports -Action Allow -Profile Private,Domain | Out-Null

Write-Host ""
Write-Host "[成功] 已放行专用/域网络 TCP 端口：8040-8043, 8440-8443！" -ForegroundColor Green
Write-Host "现在 Meta Quest 与电脑连接同一 Wi-Fi 后，即可直接访问 https://<本机IP>:8440/" -ForegroundColor Green
Write-Host ""
Read-Host "按回车键退出"
