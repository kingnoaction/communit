# 国产 AI 对话工作台

当前版本启用 3 个平台：

- `DeepSeek`
- `千问`
- `文心一言`

当前版本暂时关闭：

- `豆包`

## 启动

默认启动方式：

```powershell
npm start
```

浏览器模式推荐这样启动：

```powershell
$env:PLATFORM_MODE="browser"
$env:BROWSER_PLATFORMS="all"
$env:PLAYWRIGHT_HEADLESS="false"
node "C:/communit/src/server.js"
```

打开地址：

```text
http://127.0.0.1:3107
```

## 使用方式

1. 先在左侧平台列表中逐个点击`登录 / 校验账号`
2. 在弹出的浏览器窗口中完成登录
3. 等平台状态变成`已就绪`
4. 在右侧对话区输入提示词
5. 如有需要上传 `PDF` 或图片
6. 点击`发送到已就绪平台`

## 界面说明

- 左侧是平台账号状态和登录入口
- 右侧是对话式消息流
- 用户消息会显示为一条提问气泡
- 每个平台会生成一条独立的回复气泡
- 回复气泡会显示平台官方图标

## 附件支持

当前全局支持上传：

- `PDF`
- `PNG`
- `JPG` / `JPEG`
- `WEBP`
- `GIF`

当前限制：

- 最多 `6` 个附件
- 单文件最大 `15MB`

平台差异：

- `DeepSeek`：支持附件
- `千问`：支持附件
- `文心一言`：当前按文本对话接入

## 默认排序

当前默认排序：

```text
DeepSeek -> 千问 -> 文心一言
```

## 本地会话目录

平台登录状态保存在：

```text
C:/communit/.sessions
```

默认子目录：

- `C:/communit/.sessions/deepseek`
- `C:/communit/.sessions/qianwen`
- `C:/communit/.sessions/wenxin`

## 接口

- `GET /api/platforms`
- `POST /api/platforms/:id/auth`
- `POST /api/stream`

## 主要文件

- `src/config/platforms.js`
- `src/adapters/browserAdapter.js`
- `src/services/platformSessionService.js`
- `src/services/aggregateService.js`
- `src/server.js`
- `public/index.html`
- `public/app.js`
- `public/styles.css`
