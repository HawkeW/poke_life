# Poke Life · 小满日常

**把现实里做过的事，变成小人的成长和小屋里的回忆。**

Poke Life 是一款陪你度过日常的生活 RPG。上班时，小满坐在屏幕一角陪你敲键盘。打开小屋，左上角挂着今天的任务。你起身喝水、学会一招摄影技巧、做完自己的小游戏，这些事都能在小满的世界里留下痕迹。

![完成拍照、读书和八杯水后，小满升到 2 级，工位上多了一颗水滴](docs/office-v03.png)

## 我们想做的游戏

- **让普通的一天也有目标。** 随手记下今天的支线，把想长期做的事当作主线。重复的日常交给模板，也可以让外部 Agent 帮你把一句话整理成任务。忙的时候点一下桌宠就能记一杯水。
- **让成长有不同方向。** 人生等级记录整体积累，工作、健康、学识、创造、社交和生活分别成长。在公司写 Rust 和回家用 Rust 做游戏，练的是同一项技能。中断几天，之前的努力依然算数。
- **让经历改变熟悉的地方。** 第一次喝够八杯水时，小橘会送来一枚水滴摆件。很久以后，点开它还能想起那一天。未来可以在小星球上连接工位、家和常去的地方，用编辑器为自己的日常编排奇遇。

## 现在可以玩什么

[桌面版 v0.3.5](apps/desktop/README.md) 提供系统托盘和透明桌宠。鼠标移到小满身上即可喝水打卡，双击打开 3D 小屋。Windows 和 Mac 各自在本机保存进度。

[Android 体验版 v0.3.5](docs/android.md) 打开就进入小屋。单指转动镜头，双指缩放，点门出发去小星球。手机可以独立记任务、喝水和积累经验，在设置里预约下一次休息或喝水提醒。

试试在「记任务」里选择「拍一张日落」。完成后，点左上角头像，你会看到摄影技能和创造经验。点时钟可以回看每笔经验。也可以让外部 Agent 按[模板说明](docs/task-templates.md)生成任务，在导入预览中调整奖励。

[成长规则](docs/progression.md)记录了升级、打卡和存档迁移的计算方式。[v0.4.0 至 v0.4.3 路线图](docs/v0.4-roadmap.md)列出了跨设备存档的开发顺序和验收场景。v0.4.0 先同步喝水和关联奖励，v0.4.1 再接入任务与 CLI。长期主线、完整编辑器和内容包管理留待后续。

## 试用存档同步

按照[服务部署与连接指南](docs/sync.md)启动自建服务，在小屋设置中连接账号。试用前请备份存档。绑定前的历史进度不会自动合并。

## 让 Agent 帮你记任务

安装好 Rust、Node.js 和 pnpm 后，在仓库根目录运行 `pnpm install:agent`。它会安装独立的 Rust 命令行工具和 Codex 的 [`$poke-life` 技能](skills/poke-life/SKILL.md)。在新的 Codex 会话里试试这句话。

> $poke-life 帮我每天安排 30 分钟 Rust 学习。先看有没有重复任务，再按已有技能给经验。

随后说「我刚学了 15 分钟 Rust，帮我记上」。即使没有打开小屋也能记录。命令、安装位置和重试方式见 [CLI 使用说明](docs/cli.md)。

## 开发

桌面版使用 pnpm 工作区。在根目录执行 `pnpm install --frozen-lockfile` 和 `pnpm dev`。开发环境和打包方式见[桌面版说明](apps/desktop/README.md)。

| 目录 | 职责 |
| --- | --- |
| [apps/desktop](apps/desktop/) | Vue 3 界面、Pinia 状态、Tauri 2 原生应用与 SQLite |
| [life-store](apps/desktop/src-tauri/crates/life-store/) | 桌面、Android 与 CLI 共用的存档、经验结算及独立 CLI 入口 |
| [packages/game-core](packages/game-core/) | 日期、任务、经验和等级计算 |
| [packages/game-renderer](packages/game-renderer/) | Three.js 场景、角色动画、镜头和交互 |
| [packages/contracts](packages/contracts/) | 存档、任务和世界事件的 TypeScript 类型与 Zod 校验 |

`pnpm check` 运行严格类型检查、ESLint 和 Vitest。项目术语见 [CONTEXT.md](CONTEXT.md)，模块依赖和演进原则见 [ADR 0008](docs/adr/0008-desktop-workspace.md)。

## 网页原型

[小满日常原型](demo/README.md) 保留在独立的 `demo/` 目录，沿用原有 npm 依赖与网页部署方式。Windows 双击 [demo/start.cmd](demo/start.cmd) 启动，或进入 `demo/` 运行 `npm ci` 和 `npm run dev`。桌面端的新功能不会自动同步到该原型。
