# Poke Life · 小满日常

[桌面版 v0.2.2](apps/desktop/README.md) 提供系统托盘和透明桌宠。鼠标移到小满身上即可喝水打卡，双击打开 3D 小屋。Windows 和 Mac 各自在本机保存进度。

## 开发

桌面版使用 pnpm 工作区。在根目录执行 `pnpm install --frozen-lockfile` 和 `pnpm dev`。开发环境和打包方式见[桌面版说明](apps/desktop/README.md)。

| 目录 | 职责 |
| --- | --- |
| [apps/desktop](apps/desktop/) | Vue 3 界面、Pinia 状态、Tauri 2 原生应用与 SQLite |
| [packages/game-core](packages/game-core/) | 日期、任务、经验和等级计算 |
| [packages/game-renderer](packages/game-renderer/) | Three.js 场景、角色动画、镜头和交互 |
| [packages/contracts](packages/contracts/) | 存档、任务和世界事件的 TypeScript 类型与 Zod 校验 |

`pnpm check` 运行严格类型检查、ESLint 和 Vitest。项目术语见 [CONTEXT.md](CONTEXT.md)，模块依赖和演进原则见 [ADR 0008](docs/adr/0008-desktop-workspace.md)。

## 网页原型

[小满日常原型](demo/README.md) 保留在独立的 `demo/` 目录，沿用原有 npm 依赖与网页部署方式。Windows 双击 [demo/start.cmd](demo/start.cmd) 启动，或进入 `demo/` 运行 `npm ci` 和 `npm run dev`。桌面端的新功能不会自动同步到该原型。
