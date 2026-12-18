# 《第404号档案馆 VR》（Archive404-VR）项目工作日志

## 一、项目概览

| 项目项 | 内容 |
| :--- | :--- |
| **项目名称** | 《第404号档案馆 VR》（Archive404-VR） |
| **源码仓库** | https://github.com/jianhaozhouglitch/Archive404-VR |
| **在线访问（GitHub Pages）** | https://jianhaozhouglitch.github.io/Archive404-VR/ |
| **本地工作区** | `e:\Archieve404VR`（基于原始 Web 3D 项目 `e:\Archive404` 重构） |
| **目标头显与平台** | Meta Quest 2 / 3 / 3S / Pro（WebXR 一体机浏览器、USB 直连、Wi-Fi 无线、Quest Link）+ PC 桌面浏览器 |
| **核心技术栈** | Three.js (r180) + `@sparkjsdev/spark` (3D Gaussian Splatting) + WebXR Device API + Web Audio API + Node.js 双协议独立服务 + Git LFS + GitHub Actions Pages |
| **日志覆盖周期** | 2026-11-29 至 2026-12-01 |

---

## 二、分阶段工作日志

### 2026-11-29 · 阶段一：原项目调研、架构拆分与 VR 工具链配置

#### 1. 现状调研与技术路线确认
- 对原始目录 `e:\Archive404` 完成全量文件与代码审计：
  - 原项目包含 4 个场景（主展厅、`room` 卧室、`golconda` 戈尔康达、`cafe` 夜游者），共用同一目录与明文 HTTP 服务（`127.0.0.1`），仅主展厅具备基础 WebXR，其余 3 个 3DGS 画作场景无 VR 适配，且缺少局域网 HTTPS 安全上下文与头显联调工具。
  - 盘点本机开发环境：`Node.js v24.19.0`、`npm 11.17.0`、`Git 2.55.0`（内置 `OpenSSL 3.5.7` 与 `git-lfs 3.7.1`）、Android SDK `adb.exe`。
- 确定交付方案：**WebXR 独立多子项目架构** + **Meta Quest 深度兼容** + **4 独立子项目独立端口直跳与 URL 状态同步**。

#### 2. 本地 HTTPS 证书与 Meta Quest 联调工具链搭建
- 编写并执行 `scripts/setup-certs.mjs`（调用本机 MinGW64 `OpenSSL 3.5.7`）：
  - 生成本地 Root CA（`certs/archive404-rootCA.crt`）及覆盖 `localhost`、`127.0.0.1`、`::1` 与本机局域网 IP（`192.168.0.128` 等）的多 SAN X.509 v3 服务器证书 `certs/server.crt`。
- 编写 Meta Quest 联调辅助工具：
  - `scripts/quest-adb-bridge.mjs` + `Connect-Quest-USB.cmd`：自动定位本机 `adb.exe`，一键执行 8 端口（`8040~8043` / `8440~8443`）`adb reverse` 反向映射，使 Quest 通过 USB 直连 `http://localhost:8040/` 免 HTTPS 证书警告。
  - `scripts/allow-firewall.ps1`、`scripts/install-windows-cert.cmd`、`scripts/check-env.mjs`、`scripts/launch-all.mjs` 及一键批处理脚本（`Start-All-VR.cmd`、`Setup-Certs.cmd`、`Check-VR-Env.cmd`）。

#### 3. 共享 WebXR 引擎与 3D 空间 UI SDK 开发（`packages/vr-kit/`）
- **`xrRig.js`**：封装 `playerRig` + `local-floor` 真实身高空间、双控制器风格化握柄与动态激光射线、Meta Quest 裸手追踪（`XRHand`）、触觉震动反馈（`hapticActuators`）、左手摇杆移动 + 右手 30° 分段/平滑转向、`enableFlight` 垂直飞行模式与桌面 `V` 键 3D HUD 预览。
- **`spatialUi.js`**：解决 WebXR 立体模式下 2D HTML 不可见问题，在 Three.js 内构建头部柔和跟随任务栏、3D 空间对话/叙事卡片、世界空间目标聚焦标签与指引光点、移动/飞行舒适度防晕护盾穹顶、3D 沉浸转场穹顶，以及按 `Y/B` 键呼出的全射线可点击 **3D 空间 VR 主控菜单**。
- **`splatQuality.js`**：保留桌面端 1.4M 高斯抗畸变画质的同时，新增 Meta Quest 双目自适应档位（流畅 `340k` / 均衡 `540k` / 高清 `860k`），自动启用 `setFoveation` 与 `setFramebufferScaleFactor`，并在 XR 渲染态屏蔽 `setSize` 防止破坏立体帧缓冲。
- **`archiveState.js`**：实现紧凑 Base64URL 跨端口状态编解码（同步画作修复进度、信物归位、静音与 VR 舒适度偏好）。
- **`subprojectServer.mjs`**：独立子项目双协议（HTTP + HTTPS）服务器模板，提供 `/health` 跨域探活与 `/ca.crt` 证书下载接口，支持 COOP/COEP/CORP 响应头。

#### 4. 拆分为 4 个完全独立的 VR 子项目
通过 `scripts/sync-vr-kit.mjs` 为每个子项目独立分发运行时与 `vr-kit`，确保零跨目录运行时依赖，可单独拷贝与启动：
- **`projects/00-gallery-hub`**（HTTPS `8440` / HTTP `8040`）：主展厅（纯白画廊 → 暖木美术馆尾声），支持伸手贴掌入画、亲手放信物入槽、3D 尾声叙事与 `quest-setup.html` 联调诊断页。
- **`projects/01-bedroom-vr`**（HTTPS `8441` / HTTP `8041`）：梵高《阿尔勒的卧室》（`bedroom.ply` 112 MB），支持射线/伸手拾钥匙、开抽屉、**右手柄直接握持向日葵花束**并插瓶。
- **`projects/02-golconda-vr`**（HTTPS `8442` / HTTP `8042`）：马格里特《戈尔康达》（`golconda.ply` 64 MB + `bowler.glb`），新增 VR 3D 浮空飞行（右摇杆上下 / A 上升 / B 下降 + 防晕护盾）、射线辨认 25 位礼帽绅士与抓取咖啡券。
- **`projects/03-nighthawks-vr`**（HTTPS `8443` / HTTP `8043`）：霍珀《夜游者》（`01-splats-1(1).spz` 32 MB + `he-xixi.glb` 36 MB），修复 `models.js` 资源相对路径，支持伸手推门、3D 空间对话、**右手柄握持咖啡壶**倒咖啡、**双控制器伸手覆上女士双掌**与收下银戒指。

#### 5. 问题排查与端到端验证
- **踩坑修复**：实测发现 Windows 上 `localhost` 优先解析为 IPv6 `::1`，原服务器纯 IPv4 (`0.0.0.0`) 监听导致超时；将 `subprojectServer.mjs` 升级为 `::`（`ipv6Only: false`）IPv4/IPv6 双栈监听后解决。
- **验证通过**：27 个脚本全部通过 `node --check`，70 处静态引用与 importmap 零缺失零越界，X.509 证书链验签通过，4 个独立子项目实机拉起后 HTTP (`8040~8043`) 与 Root CA 严格校验 HTTPS (`8440~8443`) 全部 57 项资源均返回 `200 OK`。

---

### 2026-11-29 · 阶段二：GitHub 建库、Git LFS 托管与 GitHub Pages 在线发布

#### 1. Git 仓库初始化与 Git LFS 大文件托管（Commit `a89b171`）
- 编写 `.gitignore` 严格排除 `certs/` 本地私钥与证书文件，防止私钥泄漏。
- 针对超过 GitHub 100 MB 单文件硬上限的 `bedroom.ply`（106.81 MB）及大型模型文件，配置 `git lfs track "*.ply" "*.spz" "*.glb"`，成功将全部 5 个 LFS 对象（共 245 MB）及 127 个项目文件推送至新建公开仓库 `jianhaozhouglitch/Archive404-VR`。

#### 2. 解决 GitHub Pages 默认显示 README 与 LFS 指针问题（Commit `4b04087`）
- **问题定位**：
  1. 根目录缺少 `index.html`，GitHub Pages 默认分支构建会渲染 `README.md`；
  2. GitHub Pages 默认分支部署不会拉取 Git LFS 真实二进制文件（仅返回 130 字节指针文本）；
  3. 线上静态托管无本地 `:8441~8443` 端口，原跨端口跳转逻辑需适配在线路径。
- **关键核查**：审计 `spark.module.js` 确认其仅使用标准 Web Worker、零 `SharedArrayBuffer` 依赖，无需自定义 COOP/COEP 响应头即可在 GitHub Pages 原生运行。
- **实施改造**：
  - 升级 `archiveState.js` 为**双模式自适应路由**：自动区分本地 4 独立端口（`8040~8443`）与 GitHub Pages 同域独立子项目路径（`/projects/00~03/`），并同步改造 `gallery.js` 与 `quest-setup.html` 探活逻辑。
  - 新增根目录可视化 4 场景入口页 `index.html` 与 `.nojekyll`。
  - 新增 `.github/workflows/deploy-pages.yml`：通过 `actions/checkout@v4 (lfs: true)` 拉取真实二进制模型、校验文件字节数（防止误发指针文件）、打包 `_site` 并通过 `actions/deploy-pages@v4` 发布。
- **上线验证**：将仓库 Pages 部署源切换为 **GitHub Actions**，首次构建 52s 成功（产物 157 MB），实测访问 `https://jianhaozhouglitch.github.io/Archive404-VR/` 与主展厅页面均正常渲染 3D 画廊与 3 个绿色在线子项目状态。

---

### 2026-12-01 · 阶段三：消除切场景退出 VR 与过渡封面割裂体验（Commit `3349af7`）

#### 1. 问题复盘
用户实测反馈：每完成一个场景会退出 VR 模式回到 2D 浏览器页面，并需要重新点击过渡封面页才能再次进入 VR，沉浸感被打断。
定位到 3 个根因：
1. 跨页跳转前 `xrRig.js` 主动调用了 `endSessionSafely()`，直接终止了活跃的 `XRSession`；
2. 3 个子项目在下载 32~112 MB 3DGS 点云完成后才挂载 `xrRig`，错过了浏览器页面加载早期派发的 `sessiongranted` 事件；
3. 各场景入口与返回环节存在 `#cover` / `#menu` / `#end` 阻塞式过渡页。

#### 2. 架构升级：全程不断开 VR 的独立子项目热挂载 + 过渡页移除
在**保持 4 个子项目完全独立拆分架构不变**的前提下，实现双层保障方案：
- **核心层 · VR 内动态热挂载独立子项目**：
  - 为 3 个画作独立子项目（`01-bedroom-vr`、`02-golconda-vr`、`03-nighthawks-vr`）各自新增 `mountInVRHost(...)` 导出接口，并将全部资源改为 `new URL(..., import.meta.url)` 相对自身模块定位；实现完整 `dispose()` 钩子，退出时彻底调用 `scan.dispose()`、`spark.dispose()`、`sfx.dispose()` 及场景几何体/纹理回收，防止 Quest 显存泄漏。
  - 升级 `xrRig.js` 新增 `setProfile(...)` / `recenterRig(...)` / `clearHeldObjects()`，支持在**不断开同一 `XRSession`** 的前提下热切换不同场景的移动/飞行配置与控制器交互回调。
  - 升级 `spatialUi.js` 新增 `attachToScene(...)`、`setTheme(...)` 与 3D 沉浸加载卡片 `setLoadingBanner(...)`，加载远程子项目 3DGS 期间在头显内以 72Hz 持续渲染 3D 转场穹顶与加载进度，绝不黑屏卡顿或退回浏览器。
  - 升级 `00-gallery-hub` 为 VR 热挂载宿主（补充 `vendor/spark.module.js` 与 importmap，新增 `mountChapterInActiveVR` 与 `returnFromMountedChapter`），实现「主展厅 → 3 幅画作独立子项目 → 主展厅噪点溶解 → 暖木美术馆尾声」**只需进一次 VR，全程零退出**。
- **兜底层 · 自动跳过场景过渡封面页与早期 `sessiongranted` 接管**：
  - 跨页跳转自动附加 `autoplay=1`，到达后自动跳过 `#cover` / `#menu` / `#end` 直入 3D 实景。
  - 在全部 4 个 `index.html` 的 `<head>` 顶部抢先监听并缓存 `sessiongranted` 事件，同源跳转不再提前 `endSession`。

#### 3. 回归验证与线上发布
- 通过 `scripts/sync-vr-kit.mjs` 全量同步 SDK，8 个核心脚本语法校验通过、74 处静态引用零缺失、双模式热挂载模块 URL 单元测试通过。
- 推送 `3349af7` 后触发 GitHub Actions 自动部署（54s 成功），线上浏览器实测：
  - 主展厅加载 0 报错、0 失败请求；
  - 点击「夜游者」直达入口后自动跳过封面墙直接进入 3D 酒馆场景，任务 HUD 与 3DGS 点云渲染完好，0 控制台报错。

#### 4. VR 真机手持道具方向修复（2026-12-01 15:01）
- **实机反馈**：在《阿尔勒的卧室》VR 场景中，从抽屉取出的向日葵花束与 VR 手柄朝向相反。
- **根因分析与修复**：
  - `bouquet()` 花茎沿 `+Y` 向上、蝴蝶结握持点位于 `y = 0.109`，原代码中绕 X 轴正角度旋转（`rotation.x = +0.45`）导致花头朝 `+Z`（玩家手腕/身体方向）反折；修正为 `position(0, -0.10, 0.09)` + `rotation(-0.62, 0, 0)`，使蝴蝶结精确落于掌心、花头自然朝前上方（`-Z, +Y`）延展，并支持左右手谁抓握就挂在哪只手柄上。
  - 同步排查修复两处同源方向问题：《夜游者》手持咖啡壶由 `rotation.y = -Math.PI * 0.45`（壶嘴朝后）修正为 `rotation(-0.14, Math.PI * 0.5, 0)` + `position(0, -0.15, -0.07)`（手柄贴合掌心、壶嘴朝前 `-Z`）；`xrRig.js` 风格化手柄握把柱体由 `+Math.PI * 0.36` 修正为 `-Math.PI * 0.18` 贴合 Meta Quest Touch 真实倾角。

#### 5. VR 空间 HUD 清晰度与 VR 菜单朝向修复（2026-12-01 15:15）
- **实机反馈**：VR 空间 HUD 提示器距离偏远、字体偏小不易辨认；VR 菜单在部分视角或转向后朝向不正确。
- **修复内容**：
  - 将任务栏、Toast、对话框与加载卡片整体拉近至 **`0.92m ~ 0.96m`** 光学清晰区，降低顶部抬角避开 Quest 固定注视点渲染（FFR）边缘模糊区；大幅提升画布 DPI 与粗体中文字号（任务主文字 `50px`、对话 `46px`、世界聚焦标签 `48px`、菜单按钮 `35px`），并改用高对比度深色毛玻璃底板、适度降低主展厅与均衡档 FFR 强度。
  - 在 `xrRig.update` 与呼出菜单前强制执行 `playerRig.updateMatrixWorld(true)` 与 `renderer.xr.updateCamera(camera)`，消除读取旧帧 HMD 朝向导致的偏移；菜单改用精确水平偏航角 `Math.atan2` 永远正面朝向眼睛（拉近至 `1.05m`、关闭背面双面镜像）；菜单开启时锁定右摇杆转向，且玩家物理转头超过 `48°` 或走离 `0.55m` 时自动平滑跟回视野正前方（通过 360° × 5 档极端俯仰角共 45 组向量朝向测试）。

#### 6. 展厅全黑开场序幕与「开始修复」入场过渡（2026-12-01 15:58）
- **需求实现**：首次进入展厅（`projects/00-gallery-hub/`）时，默认呈现**纯黑（`#000000`）场景**，依次展示标题「《第404号档案馆》」、身份「你是：档案馆记忆修复员」、老画家阿尔茨海默症晚期委托封存记忆的完整故事背景，以及下方主按钮「开始修复」；点击「开始修复」后平滑过渡进入白色展厅。
- **双端沉浸实现（桌面 + Meta Quest VR）**：
  - **桌面端**：新增 `body.prologue-black` 纯黑序幕样式与独立纯黑 3D 场景，杜绝初始加载白屏闪烁；点击「开始修复」后纯黑序幕柔和淡出（`0.85s`）并切入纯白画廊。
  - **VR 头显端**：新增独立模块 [prologue.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/prologue.js)，在 Meta Quest VR 中呈现 **360° 纯黑虚空 + 眼前 `1.12m` 高清 3D 空间序幕面板与可激光点击的「开始修复」按钮**（支持手柄激光指向扳机点击与 `A` 键确认，序幕期间自动隐藏顶部任务 HUD 并锁定误转向/菜单），点击后通过 3D 渐隐转场穹顶无缝切换至白色展厅且全程不断开 VR。
  - **回访自动跳过**：从三幅画作子项目返回展厅（携带 `from` 或 `autoplay=1` 参数，或 VR 内热卸载返回）时自动跳过黑屏序幕，直接回到展厅继续修复流程。

#### 7. 白色展厅心跳音效增强与画作严格顺序解锁机制（2026-12-01 16:31）
- **心跳音效升级**：升级 [audio.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/audio.js) 的 `_playEcgBeep()`，将心电监护脉冲峰值由 `0.034` 提升至 `0.115`（约 3.4 倍响度），并叠加真实低频双搏心跳声（“扑通—扑通”低频基底 + 胸腔中低频泛音），确保桌面与 Meta Quest 内置扬声器均清晰可闻；新增 `playLocked()` 锁定提示音效。
- **严格顺序游玩规则**：
  - 在 [archiveState.js](file:///e:/Archieve404VR/packages/vr-kit/archiveState.js) 新增 `CHAPTER_ORDER`、`isChapterUnlocked`、`getChapterPrerequisite`、`getNextPlayableChapter`、`getChapterLockReason` 并同步至全部 4 个独立子项目。
  - 白色展厅强制按 **`《阿尔勒的卧室》 → 《戈尔康达》 → 《夜游者》`** 顺序解锁：初始仅允许点击进入《阿尔勒的卧室》，通关自动返回白色展厅后再解锁并由玩家自行点击《戈尔康达》，同理通过《戈尔康达》回到展厅后再解锁《夜游者》。
  - 在 3D 画作点击/准星/VR 激光扳机/VR 手掌贴近触碰、3D 展签铭牌、展灯聚焦亮度、3D VR 菜单、桌面暂停菜单与入口状态胶囊等全部通道统一实施锁定校验与清晰提示，同时扩展桌面鼠标直点画作与远距点击命中（`8.5m`）。

#### 8. HUD 提示器移至视角左下角（2026-12-01 17:00）
- **实机反馈**：VR 与桌面 HUD 提示器原处于视角正中区域，会遮挡游玩中心视线。
- **优化内容**：
  - **VR 3D 空间 HUD**（[spatialUi.js](file:///e:/Archieve404VR/packages/vr-kit/spatialUi.js)）：将主任务提示卡 `missionCard` 移至视角左下角 `(-0.355, -0.265, -0.94)`（水平 `-34.9° ~ -6.5°`、垂直 `-18.3° ~ -10.5°`），将临时通知 `toastCard` 紧贴置于其正上方 `(-0.355, -0.135, -0.94)`（同样保持在左下角不挡正中），新增 `orientHudCardToEye(...)` 让面板法线精确正对双眼（`dot = 1.0000`）消除斜视畸变，并同步放粗字号（`54px` / `44px`）；同步小幅下移剧情对白字幕卡避免遮挡人物面部。
  - **桌面 2D HUD**：同步将全部 4 个子项目（`00-gallery-hub`、`01-bedroom-vr`、`02-golconda-vr`、`03-nighthawks-vr`）的任务提示卡与展厅 Toast 统一移至画面左下角，彻底敞开中央视野。

#### 9. VR 菜单新增「重置记忆进度（无需刷新）」（2026-12-01 17:16）
- **功能实现**：在主展厅 [gallery.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/gallery.js) 新增 `resetGalleryProgressInPlace()` 原地重置流程，并在 3D 空间 VR 主控菜单新增独立暖琥珀色（`warning`）按钮 **`重置记忆进度（无需刷新）`**（同步在 [spatialUi.js](file:///e:/Archieve404VR/packages/vr-kit/spatialUi.js) 增加 `warning` 按钮配色与红色退出 VR 按钮明确区分）。
- **原地无感重置**：在暖木展厅尾声或任意阶段点击重置后，**全程不退出 VR、无需刷新浏览器**：自动保留当前 VR 转向/晕影偏好与静音设置，清空修复进度与 URL 残留参数，即时复原冷白展厅光影、3 幅画噪点与展签锁定态、收回中央展台与三件信物光束、隐藏肖像画、切换回白色展厅心跳音效并将玩家复位至正对《阿尔勒的卧室》的起始位置；同步让桌面暂停菜单与尾声弹窗的重置按钮复用同一无刷新重置逻辑。

#### 10. 暖木展厅动态妻子肖像《微风中的蓝纱》、真相文字、三画防误触锁定与全黑「修复完成」语音尾声（2026-12-01 17:48）
- **动态妻子肖像（GPU 实时 1:1 移植）**：从《微风中的蓝纱.html》提取原图至 [wife-blue-veil.jpg](file:///e:/Archieve404VR/projects/00-gallery-hub/assets/wife-blue-veil.jpg)，按真实 `1284×1616` 竖幅比例重构第四面主墙画框与三束汇聚暖光中心；将 14 秒循环微风飘动算法（6 条纱巾带 + 脸部/帽/衣身/签名静止遮罩 + 阵风波纹）完整移植进 [shaders.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/shaders.js) 的 GPU Fragment Shader，在 Meta Quest VR 下零 CPU 开销流畅运行。
- **照片下方可点击真相说明牌**：在 [architecture.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/architecture.js) 中将肖像下方改为高清可交互牌匾，逐字展示「揭晓真相！前三幅画，正是画家年轻时与妻子在美术馆约会看展时共同欣赏过的作品。即便疾病抹去了他的大部分记忆，可在他的潜意识深处，构筑精神家园的蓝本，仍全部源于他们共同的艺术回忆与爱意。」并支持桌面鼠标直点、`E` 键、VR 激光扳机与贴近触碰交互。
- **暖木展厅三画锁定防误触**：在 [archiveState.js](file:///e:/Archieve404VR/packages/vr-kit/archiveState.js) 中，当三幅画全部修复进入暖木展厅后，全通道锁定 3 个画作子项目入口不可再进入（防止尾声误触离开），仅在通过菜单重置记忆进度后重新解锁。
- **全黑「修复完成」尾声与中文语音提示**：新增 [ending.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/ending.js)、桌面 `#endingOverlay` 及预合成离线普通话语音 [repair-complete-voice.wav](file:///e:/Archieve404VR/projects/00-gallery-hub/assets/repair-complete-voice.wav)（兼备 Web Speech API 兜底）。点击照片下方文字后，在桌面与 VR 内平滑切入纯黑场景显示「修复完成」，同步播放清晰的语音提示「修复流程完毕，神经链接断开」，并支持在黑屏尾声中无需刷新直接重新开始或呼出 VR 菜单重置。

#### 11. 已通关画作即时锁定、《戈尔康达》八音盒与粒子消散、暖木展厅咖啡票信物修复及尾声副标题（2026-12-01 18:29）
- **已通关画作即时锁定防误触**：升级 [archiveState.js](file:///e:/Archieve404VR/packages/vr-kit/archiveState.js) 的 `isChapterUnlocked`，每修复完一幅画返回白色展厅后即刻锁定该已游玩画作（全程任意时刻仅开放当前下一幅待修复画作，杜绝误触重进），并通过菜单重置进度后重新开放。
- **《戈尔康达》八音盒音画升级**：
  - 在 [sfx.js](file:///e:/Archieve404VR/packages/vr-kit/sfx.js) 新增《戈尔康达》专属八音盒引擎：探索期经 `840 Hz` 低通滤波、微走音抖动与随机停顿，呈现**断断续续、略显模糊**的失真记忆听感；找到真身显现咖啡票瞬间，调用 `setGolcondaMusicBoxClear(true)` 放开 `9600 Hz` 滤波与金属钢片泛音，转为**清澈连贯**的八音盒圆舞曲。
  - 在 [02-golconda-vr/src/game.js](file:///e:/Archieve404VR/projects/02-golconda-vr/src/game.js) 新增 `createBowlerParticleSystem`（VR 热挂载与桌面独立模式双端同步），扣动扳机/点选空中礼帽绅士时，人物瞬间化作按身形着色的 3D 粒子云向四周 360° 飘散（真身更绽放暖金粒子流）。
- **暖木展厅第二个信物修复**：在 [architecture.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/architecture.js) 保留第一件「黄铜旧钥匙」与第三件「素圈银戒指」不变，将第二个展槽模型替换为双面高清复古 3D **`Phillies 咖啡票`**（`createRelicCoffeeTicket`）并统一各处信物名称显示。
- **全黑「修复完成」场景新增副标题**：在 VR 端 [ending.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/ending.js) 与桌面端 [index.html](file:///e:/Archieve404VR/projects/00-gallery-hub/index.html) / [style.css](file:///e:/Archieve404VR/projects/00-gallery-hub/src/style.css) 的全黑「修复完成」下方增添暖金色衬线副标题 **`致爱，于遗忘的尽头`**。

#### 12. 白色展厅彩云残留修复、去除「独立子项目」文案、《夜游者》戒指放大与取消结局提示音（2026-12-01 18:56）
- **修复白色展厅彩云残留 Bug**：定位原因为 VR 入画跳转结束后进入热挂载画作时未隐藏 `paintSwirl` 粒子系统，返回白色展厅时 260 颗大尺寸油画笔触彩云仍冻结悬浮在画前。现已在 [shaders.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/shaders.js) 为 `paintSwirl` 增加 `isVisible()` 并在 `hide()` 同步重置粒子尺寸；在 [gallery.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/gallery.js) 的跳转收尾、章节热挂载、返回展厅、原地重置、进入游玩/结局与主循环非 `portal` 状态守卫中全路径隐藏彩云并复位画作触碰态，根除残留。
- **全面删除场景跳转与界面中的「独立子项目」描述**：统一清理主展厅、入口页及三幅画作场景（[gallery.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/gallery.js)、[room.js](file:///e:/Archieve404VR/projects/01-bedroom-vr/src/room.js)、[02-golconda-vr/src/game.js](file:///e:/Archieve404VR/projects/02-golconda-vr/src/game.js)、[03-nighthawks-vr/src/game.js](file:///e:/Archieve404VR/projects/03-nighthawks-vr/src/game.js) 及各 `index.html`）跳转加载条、VR 空间 HUD、菜单副标题与标题栏中的“独立子项目 / 子项目”技术术语，统一改为沉浸式“记忆画作”剧情表述。
- **放大《夜游者》银戒指建模**：在 [03-nighthawks-vr/src/models.js](file:///e:/Archieve404VR/projects/03-nighthawks-vr/src/models.js) 的 `makeRing()` 中将戒指按 `2.6×` 等比放大（外径约 `7.64 cm × 8.24 cm`、高 `2.55 cm`，底面 `min.y = 0.0011 m` 紧贴吧台不穿模、不与咖啡杯碟重叠），同时优化银质与宝石自发光质感并同步微调 [03-nighthawks-vr/src/game.js](file:///e:/Archieve404VR/projects/03-nighthawks-vr/src/game.js) 的拾取判定中心与半径，使戒指在深夜酒馆与 VR 中清晰易见、易拾取。
- **去掉全黑结局场景提示音**：移除 [gallery.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/gallery.js) 启动时的结局语音预加载及 `enterEndingBlackScene()` 中的 `playRepairCompleteVoice()` / 断联提示音调用，切入结局时静默淡出背景音乐，同时完整保留原有全黑画面（「修复完成」+「致爱，于遗忘的尽头」+ 延迟显现的「重新开始修复」按钮）。

#### 13. 《蓝色面纱》展签、替换《夜游者》原作画、移除多余副标题及银戒指倾斜悬浮淡绿光效（2026-12-01 19:57）
- **新增《The Blue Veil（蓝色面纱）》展签**：在 [architecture.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/architecture.js) 为暖木展厅第四面主墙的动态妻子肖像右侧添加与前三幅画同尺寸（`0.46m × 0.32m`）、同版式（`512 × 360` 暖木金边卡片）的美术馆展签，标注「作品：The Blue Veil（蓝色面纱）」与「作者：埃德蒙·查尔斯·塔贝尔」，并在 [gallery.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/gallery.js) 同步随肖像显影淡入及重置隐藏。
- **替换第三幅画《夜游者》展厅画面为原作版本**：将用户提供的爱德华·霍珀《夜游者》原作（`1024×676`）替换写入 [nighthawks.jpg](file:///e:/Archieve404VR/projects/00-gallery-hub/assets/nighthawks.jpg)，并在 [architecture.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/architecture.js) 将第三幅画框等比调整为 `2.68m × 1.77m` 以贴合原作宽画幅比例，避免画面拉伸压缩。
- **去除《夜游者》过场画面「· 最后一杯咖啡」字样**：清理 [03-nighthawks-vr/index.html](file:///e:/Archieve404VR/projects/03-nighthawks-vr/index.html) 封面主标题及 [index.html](file:///e:/Archieve404VR/index.html) 卡片标题，统一显示为简洁的「夜游者」。
- **升级《夜游者》银戒指倾斜悬浮旋转与淡绿色游戏道具提示光效**：重构 [03-nighthawks-vr/src/models.js](file:///e:/Archieve404VR/projects/03-nighthawks-vr/src/models.js) 的 `makeRing()` 并接入 [03-nighthawks-vr/src/game.js](file:///e:/Archieve404VR/projects/03-nighthawks-vr/src/game.js)（VR 热挂载与桌面独立双模式同步驱动）：戒指以倾斜姿态（`pitch ≈ 33°`、`roll ≈ 16°`）悬浮在距吧台桌面约 `5 cm` 处上下轻盈起伏并持续自转，叠加淡绿色柔光光晕（Billboard Sprite）、淡绿色局部 `PointLight`、吧台表面双层淡绿呼吸/扩散脉冲光环及 22 颗螺旋上升淡绿星尘光点，同时将交互焦点高度同步校准至悬浮中心。

#### 14. 修正真相展签「这四幅画」与黑屏结局「退出」返回开始页面（2026-12-01 20:23）
- **真相展签文案修正**：在 [architecture.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/architecture.js) 将妻子动态肖像下方可点击真相展签的“前三幅画”修改为 **“这四幅画”**。
- **黑屏结局按钮改为「退出」并返回开始页面**：
  - 将全黑「修复完成」结局场景的按钮文案统一由「重新开始修复」改为 **「退出」**（桌面端 [projects/00-gallery-hub/index.html](file:///e:/Archieve404VR/projects/00-gallery-hub/index.html) 与 VR 端 [ending.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/ending.js)，同步收窄 VR 按钮宽度至 `280px` 保持比例协调）。
  - 在 [gallery.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/gallery.js) 新增 `exitEndingToStartPage()`：点击「退出」后自动清空记忆进度与展厅状态、切回纯黑《第404号档案馆》开始页面（`#cover`，含「开始修复」与「进入 VR 头显模式」按钮）；若当前在 VR 会话内则平稳结束 VR 会话直接回到开始页面，并在重新点击「开始修复」时自动恢复白色展厅心跳与环境音。

#### 15. 手机端浏览器自动识别并启用虚拟行走摇杆、交互按钮与触屏视角优化（2026-12-18 18:18）
- **新增共享移动端触控 SDK**：在 [mobileControls.js](file:///e:/Archieve404VR/packages/vr-kit/mobileControls.js) 实现 `isMobileBrowser()` 与 `createMobileControls()`，并加入 [sync-vr-kit.mjs](file:///e:/Archieve404VR/scripts/sync-vr-kit.mjs) 自动同步至全部 4 个子项目：
  - **精准设备识别**：自动识别 iOS / Android / 微信 / QQ / 鸿蒙 / iPad 等移动端触屏浏览器（同时显式排除 Meta Quest / Pico / Vive 等 VR 头显浏览器，且在 `xr.isPresenting()` 沉浸态下自动隐藏，支持 `?mobile=1` 强制预览与 `?mobile=0` 关闭）。
  - **左下角多点触控虚拟摇杆**：独立 `pointerId` 追踪与 `setPointerCapture`，支持左手推摇杆行走、右手滑屏环顾同时操作；支持随展厅冷白/暖木主题与深色画作主题自动配色。
  - **右下角动态「交互」按钮与可选升降/菜单按键**：准星命中画作/信物/物品/真相展签或对话可推进时自动点亮脉冲光环并实时显示动作文案（如「拾取」「继续」「完成」）；《戈尔康达》场景额外提供「▲ 上升 / ▼ 下降」空中飞行按键；三个独立画作关卡提供右上角紧凑「菜单」按钮替代桌面 `Esc` 键。
  - **手机端 HUD 防遮挡自适应**：仅在激活时为 `body` 添加 `mobile-touch-active`，将任务卡移至左上角、通知与字幕适当上移，为底部摇杆与交互按钮留出充足触控区，对桌面端与 VR 端零影响。
- **优化触屏视角拖拽**：升级 [lookControls.js](file:///e:/Archieve404VR/packages/vr-kit/lookControls.js)，设置 `canvas.style.touchAction = 'none'` 防止手机浏览器滚动/下拉刷新，针对 `pointerType === 'touch'` 提升滑动灵敏度（`1.32×`）与点击容差（`12px`），并防范多指误触。
- **全四场景接入与防缓存**：将虚拟摇杆、交互按钮及防缩放 viewport 接入 [gallery.js](file:///e:/Archieve404VR/projects/00-gallery-hub/src/gallery.js)、[room.js](file:///e:/Archieve404VR/projects/01-bedroom-vr/src/room.js)、[02-golconda-vr/src/game.js](file:///e:/Archieve404VR/projects/02-golconda-vr/src/game.js)、[03-nighthawks-vr/src/game.js](file:///e:/Archieve404VR/projects/03-nighthawks-vr/src/game.js) 及四个入口 `index.html`，并统一升级版本号至 `?v=20261218-mobile`。

---

## 三、关键里程碑与提交记录汇总

| 日期时间 | Commit | 核心交付内容 | 变更规模 |
| :--- | :---: | :--- | :--- |
| 2026-11-29 17:02 | `a89b171` | 完成 4 独立 VR 子项目拆分、Meta Quest WebXR 交互与 3D 空间 UI SDK、OpenSSL 证书与 ADB 联调工具链、Git LFS 大文件托管 | 127 个文件（含 245 MB LFS 资产） |
| 2026-11-29 18:04 | `4b04087` | 新增 GitHub Pages 4 场景入口页、双模式子项目路由与 GitHub Actions (`lfs: true`) 自动部署上线 | 11 个文件（+740 / -180 行） |
| 2026-12-01 14:22 | `3349af7` | 实现 VR 内不断开 `XRSession` 的独立子项目热挂载、显存/音频彻底回收、自动跳过场景过渡封面页与早期 `sessiongranted` 接管 | 31 个文件（+19,124 / -687 行） |
| 2026-12-01 15:01 | `7dacd9d` | 修复《阿尔勒的卧室》向日葵花束、《夜游者》咖啡壶及 Quest 手柄握把朝向，并归档项目工作日志 | 9 个文件（+189 / -12 行） |
| 2026-12-01 15:20 | `c239a4e` | 拉近并放大 VR 空间 HUD 提示器、修复 VR 菜单朝向偏移并增加菜单开启转向锁与自动跟回 | 12 个文件（+221 / -118 行） |
| 2026-12-01 16:00 | `444d571` | 新增展厅全黑开场序幕（桌面全黑 + VR 360° 全黑 3D 空间面板）与「开始修复」平滑进入白色展厅过渡 | 15 个文件（+808 / -79 行） |
| 2026-12-01 16:37 | `0345f17` | 调大白色展厅心跳音效、新增三幅画严格顺序解锁限制与通关返回展厅指引 | 16 个文件（+487 / -83 行） |
| 2026-12-01 17:02 | `6d44a21` | 将 VR 3D 空间 HUD 与 4 子项目桌面 HUD 提示器统一移至视角左下角并精确面向眼部 | 10 个文件（+184 / -119 行） |
| 2026-12-01 17:21 | `534a487` | 在 VR 主控菜单新增「重置记忆进度（无需刷新）」原地重置功能，暖木展厅无需刷新即可重玩 | 7 个文件（+158 / -12 行） |
| 2026-12-01 17:52 | `4493de5` | 暖木展厅换装动态妻子肖像《微风中的蓝纱》、添加可点击揭晓真相文字、锁定三画防误触及全黑「修复完成」语音尾声 | 15 个文件（+915 / -87 行） |
| 2026-12-01 18:29 | `b6ba378` | 已通关画作即时锁定、《戈尔康达》模糊→清晰八音盒与人物粒子消散、暖木展厅咖啡票信物修复及尾声副标题 | 17 个文件（+765 / -95 行） |
| 2026-12-01 18:56 | `8220eb6` | 修复白色展厅彩云残留 Bug、清除各场景「独立子项目」文案、放大《夜游者》戒指建模并取消黑屏结局提示音 | 12 个文件（+111 / -79 行） |
| 2026-12-01 19:57 | `bacba48` | 新增《蓝色面纱》同款展签、替换《夜游者》展厅原作画、移除过场多余副标题及银戒指倾斜悬浮旋转与淡绿色提示光效 | 8 个文件（+268 / -20 行） |
| 2026-12-01 20:23 | `f4ad0d7` | 真相展签「前三幅画」改为「这四幅画」，全黑结局按钮改为「退出」并支持重置返回开始页面 | 5 个文件（+171 / -9 行） |
| 2026-12-01 20:56 | `edd6967` | 为核心模块与贴图加入防缓存版本参数、优化中文避头点换行并强化退出硬清缓存 | 10 个文件（+52 / -21 行） |
| 2026-12-18 18:18 | `HEAD` | 识别手机浏览器自动显示左下角虚拟行走摇杆、右下角动态交互按钮及《戈尔康达》飞行升降键，并优化触屏环顾 | 25 个文件 |

---

## 四、后续可继续优化的方向（供参考）

1. **3DGS 资产体积进一步压缩**：目前 `bedroom.ply`（112 MB）与 `golconda.ply`（64 MB）为未压缩 PLY 格式，后续可转换为 `.spz` 格式（预计体积缩小 70%~85%），显著加快 Meta Quest 无线在线首次加载速度。
2. **VR 实机细节打磨**：可在 Meta Quest 3 真机完整走通一轮主展厅 → 3 关 → 尾声流程，按实际体感微调手持向日葵/咖啡壶握持角度、移动速度及 3D 空间文字字号。
3. **版本同步提醒**：本工作日志生成于本地工作区 [WORKLOG.md](file:///e:/Archieve404VR/WORKLOG.md)，如需同步归档到 GitHub 仓库，可执行一次 `git add WORKLOG.md && git commit && git push`。
