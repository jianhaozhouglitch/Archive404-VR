# 《第404号档案馆 VR》独立多子项目架构（Meta Quest WebXR 版）

> **在线直接体验（GitHub Pages 官方 HTTPS，支持 Meta Quest 浏览器与 PC 桌面直开）**：
> - **总入口（4 场景选择页）**：https://jianhaozhouglitch.github.io/Archive404-VR/
> - **主展厅 · 第404号档案馆**：https://jianhaozhouglitch.github.io/Archive404-VR/projects/00-gallery-hub/
> - **子项目 I · 《阿尔勒的卧室》VR**：https://jianhaozhouglitch.github.io/Archive404-VR/projects/01-bedroom-vr/
> - **子项目 II · 《戈尔康达》VR**：https://jianhaozhouglitch.github.io/Archive404-VR/projects/02-golconda-vr/
> - **子项目 III · 《夜游者》VR**：https://jianhaozhouglitch.github.io/Archive404-VR/projects/03-nighthawks-vr/

本项目基于原始作品 `e:\Archive404` 完整重构为 **Meta Quest 2 / 3 / 3S / Pro 兼容的 WebXR VR 架构**，并按场景彻底拆分为 **4 个完全独立、可单独开发和独立端口运行的子项目**，在主展厅贴掌入画时直接跨子项目跳转，通关后再携带 URL 状态参数无缝同步回主展厅。

---

## 一、独立多子项目结构与端口规划

每个子项目都自带独立的 `package.json`、`project.config.json`、`server.mjs`、独立素材 `assets/` 与自包含运行时 `vendor/`（Three.js + Spark 3DGS + `vr-kit`），**运行期互不依赖，可单独拷贝或单独启动**：

| 序号 | 子项目目录 | 场景内容 | HTTPS 端口（Wi-Fi VR） | HTTP 端口（USB / 桌面） | 独立启动脚本 |
| :--- | :--- | :--- | :---: | :---: | :--- |
| 主项目 | `projects/00-gallery-hub` | 主展厅（纯白画廊 → 暖木美术馆尾声） | `8440` | `8040` | `Start-Gallery.cmd` |
| 子项目 I | `projects/01-bedroom-vr` | 梵高《阿尔勒的卧室》（3DGS + 钥匙/抽屉/向日葵/花瓶） | `8441` | `8041` | `Start-Bedroom.cmd` |
| 子项目 II | `projects/02-golconda-vr` | 马格里特《戈尔康达》（3DGS + VR 3D 浮空飞行 + 咖啡券） | `8442` | `8042` | `Start-Golconda.cmd` |
| 子项目 III | `projects/03-nighthawks-vr` | 霍珀《夜游者》（3DGS + 推门/倒咖啡/握双手/银戒指） | `8443` | `8043` | `Start-Nighthawks.cmd` |

### 跨端口独立跳转与状态同步机制
- 主展厅跳入画作子项目：`https://<host>:8441/?hub=<主展厅源>&state=<紧凑编码进度与VR设置>&vr=1`
- 画作子项目修复完毕弹回主展厅：`https://<host>:8440/?from=bedroom&justRestored=bedroom&state=<更新后进度>&vr=1`
- 若某幅画的子项目需要部署到组员的另一台电脑或不同端口，只需修改 `projects/00-gallery-hub/project.config.json` 中对应章节的 `url` 或 `httpsPort` / `httpPort` 即可。

---

## 二、本机已配置的 VR 软件与联调工具

本工作区已自动检测并配置好以下工具链（无需额外重型引擎或云服务）：

1. **Node.js `v24.19.0`**：运行 4 个独立子项目的双协议（HTTPS + HTTP）静态与健康检查服务。
2. **OpenSSL `3.5.7` 本地 HTTPS 证书工具链**（`scripts/setup-certs.mjs` + `Setup-Certs.cmd`）：
   - 已在 `certs/` 生成专属本地根证书 `archive404-rootCA.crt` 与包含 `localhost`、`127.0.0.1` 及本机全部局域网 IP（如 `192.168.0.128`）的多 SAN 服务器证书 `server.crt`。
   - 若更换 Wi-Fi 导致本机 IP 变化，运行 `Start-All-VR.cmd` 时会自动检测并重新签发证书，也可手动双击 `Setup-Certs.cmd`。
3. **Meta Quest USB ADB 端口反向映射工具**（`scripts/quest-adb-bridge.mjs` + `Connect-Quest-USB.cmd`）：
   - 已自动对接本机 Android SDK 的 `adb.exe`，一键把 `8040~8043` 和 `8440~8443` 映射至 Meta Quest 的 `localhost`，并自动唤起 Meta Quest Browser。
4. **Windows 防火墙 & 根证书辅助脚本**：
   - `scripts/allow-firewall.ps1`：右键以管理员运行，一键放行专用网络 TCP `8040-8043, 8440-8443`（供 Wi-Fi 无线头显访问）。
   - `scripts/install-windows-cert.cmd`：一键将本地根证书加入 Windows 当前用户受信任区（供 PC 浏览器 / Quest Link 免证书提示）。
5. **Meta Quest 联调诊断页**：启动后访问 `https://<本机IP>:8440/quest-setup.html`（或 `http://localhost:8040/quest-setup.html`），可实时查看 4 个子项目在线状态、WebXR 能力检测及一键下载根证书。

---

## 三、Meta Quest 2 / 3 / 3S / Pro 启动与连接指南

### 推荐方式 A：USB-C 数据线直连（零证书警告、最低延迟）
1. 双击根目录 **`Start-All-VR.cmd`**，启动全部 4 个独立子项目。
2. 确保 Meta Quest 已开启「开发者模式」并通过 USB-C 线连接电脑（头显内点击「允许 USB 调试」）。
3. 双击根目录 **`Connect-Quest-USB.cmd`**，脚本会自动完成 8 个端口反向代理并拉起 Quest 浏览器。
4. 在 Meta Quest Browser 中直接访问 **`http://localhost:8040/`**（Chromium/Quest 原生将 `localhost` 视为 WebXR 安全上下文，**全程无任何 HTTPS 证书警告**），点击「进入 VR 头显模式」即可体验！

### 推荐方式 B：Wi-Fi 无线局域网直连（完全无线）
1. 首次使用前，右键 **`scripts/allow-firewall.ps1`** → 使用 PowerShell（管理员）运行，放行局域网端口。
2. 双击 **`Start-All-VR.cmd`**，查看终端输出的本机局域网地址（例如 `https://192.168.0.128:8440/`）。
3. 确保 Meta Quest 与电脑连接同一 Wi-Fi，在 Meta Quest Browser 打开 **`https://192.168.0.128:8440/quest-setup.html`**：
   - **快速方式**：在该页面点击各子项目旁的「独立打开 / 首次信任」依次点「高级 → 继续访问」，即可无阻碍跨端口跳转；
   - **一劳永逸方式**：在该页面点击下载 `archive404-rootCA.crt`，在 Quest 设置（安全 / 加密与凭据 → 安装 CA 证书）导入后永久免提示。

### 推荐方式 C：PC 桌面无头显调试 / Quest Link PC VR
- **PC 桌面预览 3D VR 界面**：启动 `Start-All-VR.cmd` 打开 `http://localhost:8040/`，进入任意场景后按 **`V`** 键可实时开启 **3D 空间 VR HUD 预览**，按 **`B`** 键呼出 **3D 空间 VR 主控菜单**，无需戴头显也能完整测试所有 VR 空间界面。
- **Chrome 桌面 VR 硬件模拟（可选）**：可在 Chrome / Edge 扩展商店安装 Meta 官方的 **Immersive Web Emulator** 插件，直接模拟 Meta Quest 3 双目立体视图与双手柄操作。

---

## 四、Meta Quest 手柄与裸手操作说明

| 操作 | Meta Quest Touch / Touch Plus 手柄 | 裸手追踪 (Hand Tracking) / 说明 |
| :--- | :--- | :--- |
| 漫游移动 | **左手摇杆**（按下左摇杆或按住左握键加速） | 按头部朝向平滑移动 |
| 视角转向 | **右手摇杆左右**（默认 30° 舒适分段转向） | 可在 3D VR 菜单切换为「平滑转向」 |
| 垂直飞行（仅《戈尔康达》） | **右手摇杆上下** 或 **右手 A 上升 / B 下降**（左手 X 也可上升） | 内置移动/飞行防晕护盾，可随时开关 |
| 射线交互 / 推进对话 | **左右食指扳机键**（或按右手 A 推进对话） | 裸手捏合触发，带手柄触觉震动反馈 |
| 直接伸手物理交互 | **伸出手柄贴近目标**：主展厅贴掌入画、放信物入槽；卧室拿钥匙/抽屉/向日葵/插花瓶；夜游者推门、倒咖啡、**伸出双手握住女士双掌** | 卧室向日葵与夜游者咖啡壶拾取后会**直接握在右手控制器上** |
| 3D 空间 VR 菜单 | **左手 Y 键**（非飞行场景下 **右手 B 键** 也可打开） | 可随时返回白色展厅、切换 VR 3DGS 画质（流畅/均衡/高清）、转向模式与防晕护盾 |

---

## 五、二次开发与常用命令

```bash
# 一键启动全部 4 个独立子项目
npm start

# 仅启动某一个独立子项目（例如只调试《夜游者》）
cd projects/03-nighthawks-vr && npm start

# 若修改了 packages/vr-kit 中的共享 VR SDK，一键同步到 4 个独立子项目
npm run sync-kit

# 重新生成覆盖当前局域网 IP 的 HTTPS 证书
npm run certs:force

# 执行环境与 4 子项目完整性体检
npm run check
```
