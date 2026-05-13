# Communit 桌面版构建说明

## 运行桌面版

```powershell
npm install
npm run start:desktop
```

桌面版会自动以如下模式启动内置服务：

- `PLATFORM_MODE=browser`
- `BROWSER_PLATFORMS=all`
- `PLAYWRIGHT_HEADLESS=false`

## 生成 Windows 安装包

```powershell
npm run build:win
```

构建产物默认输出到 `dist` 目录：

- `dist/Communit Setup 0.2.0.exe`：Windows 安装程序
- `dist/win-unpacked/Communit.exe`：免安装可执行目录

## 说明

- 构建脚本会先执行 `npm run install:browser`，把 Playwright 的 Chromium 浏览器下载到项目内，确保打包后的桌面版可以直接使用。
- 当前使用 Electron 默认图标。如果需要正式发布，建议补充 `icon.ico`。
- 平台登录态仍保存在项目根目录下的 `.sessions` 中。
