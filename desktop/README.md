# 小满日常 · 桌面版 v0.2

![小满在工位喝水，底部有打卡和回小屋按钮](preview.png)

启动后小满会带着书桌出现在桌面右下角。常驻时播放从 3D 工位导出的透明动画帧。打开小屋才运行完整的 3D 场景和背景音乐，关闭小屋后仍可打卡。

| 想做什么 | 操作 |
| --- | --- |
| 记一杯水 | 鼠标移到小满身上，点水滴。也可以在托盘或菜单栏点「喝一杯水」 |
| 看待办、改错或出门 | 双击小满或点小屋。小屋内点时钟可撤销今天的一杯，其他操作见[小屋指南](../demo/README.md) |
| 和小满互动 | 单击打招呼，右键让小满小憩 15 秒，按住拖动书桌 |
| 设置喝水提醒 | 在托盘勾选「每小时提醒喝水」。应用从启动起每小时检查，今天不足 8 杯才会弹出桌宠气泡，隐藏桌宠时看不到气泡 |
| 给其他窗口让路 | 在托盘隐藏桌宠或打开整窗「鼠标穿透」。选「显示桌宠并恢复交互」即可恢复 |
| 换屏后找不到小满 | 在托盘点「找回桌宠位置」，或重新启动应用唤回已有实例 |
| 完全退出 | 在托盘点「退出小满日常」 |

## 存档

每台电脑有一份独立的 SQLite 存档。托盘、桌宠和小屋共用杯数，任务和经验也会保留。v0.2 不需要账号，不同步两台设备，也不会自动导入浏览器原型的记录。备份前请先从托盘完全退出。

- Windows 存在 `%APPDATA%\com.hawkew.pokelife\life.sqlite3`。
- macOS 存在 `~/Library/Application Support/com.hawkew.pokelife/life.sqlite3`。

数据库将生活事件和当前状态放在同一事务内写入。音量、提醒开关和窗口位置存在单独的设备设置表。下次启动会恢复可交互的桌宠。设计见[桌面陪伴](../docs/adr/0006-desktop-companion.md)和[本机存档](../docs/adr/0007-local-first-saves.md)。

## 从源码运行

准备 Node.js 22.12+ 和稳定版 Rust。Windows 需要 MSVC C++ 构建工具、Windows SDK 和 WebView2。macOS 需要 Xcode 命令行工具。详见 [Tauri 开发环境](https://v2.tauri.app/start/prerequisites/)。

在仓库根目录运行以下命令。

```sh
npm ci --prefix demo
npm ci --prefix desktop
npm run dev --prefix desktop
```

桌面版构建时复用 `demo/` 的 Vite 和场景，结果放到 `desktop/dist/`。修改前端后重新启动开发命令即可更新。独立运行网页原型时仍然使用浏览器本地存储。

## 测试与打包

```sh
npm test --prefix demo
npm run web --prefix desktop
cargo test --locked --manifest-path desktop/src-tauri/Cargo.toml
```

在 Windows x64 上生成当前用户可安装的 NSIS 包。

```sh
npm run build --prefix desktop -- --bundles nsis
```

在 Mac 上生成 Apple Silicon 和 Intel 通用的 DMG。

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
npm run build --prefix desktop -- --target universal-apple-darwin --bundles dmg
```

[Desktop builds](../.github/workflows/desktop.yml) 支持手动运行、相关目录的 PR 和 `desktop-v*` 标签。两端的测试构建作为 Actions 产物保存。当前没有配置正式分发签名或 macOS 公证，透明桌宠在 macOS 使用私有 API。
