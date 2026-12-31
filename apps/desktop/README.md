# 小满日常 · 桌面版 v0.6.0

设置中的「另一个自己」可分别选择渲染器（默认 3D 工位，2D 像素小屋为可选）、人物形象、A1 经典粗像素 / A2 精致像素和房间主题。选择后先预览动作，再保存；恢复已保存可取消试选。预览与保存按所选渲染器解析；仅含 3D 资源的包会明确提示「该包无 2D 预览」但仍可保存并在 3D 小屋生效。外观属于本机设置，小屋与桌宠共用，重启恢复，不改变成长、任务或同步。点击小屋书桌工作、沙发休息、空地散步，出门仍进入原有 3D 小星球。「资源包」可导入本机 `.pokepack`（人物、动作、房间、家具替换），查看已安装列表并启用、停用或卸载；无效包不会改变当前外观或已安装包。开发验收见 [v0.6.0](../../docs/verification/v0.6.0.md)。

在设置中展开「存档同步」，按[同步指南](../../docs/sync.md)连接服务。

同一项目也可构建 [Android 体验版](../../docs/android.md)。以下托盘和桌宠操作仅适用于桌面。

![小满在工位喝水，底部有打卡和回小屋按钮](preview.png)

启动后小满会带着书桌出现在桌面右下角。常驻时播放从 3D 工位导出的透明动画帧。打开小屋才运行完整的 3D 场景和背景音乐，关闭小屋后仍可打卡。

| 想做什么           | 操作                                                                                       |
| ------------------ | ------------------------------------------------------------------------------------------ |
| 记一杯水           | 鼠标移到小满身上，点水滴。也可以在托盘或菜单栏点「喝一杯水」                               |
| 看待办、改错或出门 | 双击小满或点小屋。小屋内点时钟可撤销今天的一杯，其他操作见[小屋指南](../../demo/README.md) |
| 和小满互动         | 单击打招呼，右键或点击月亮小憩 15 秒，再按一次可以提前结束，按住拖动书桌                   |
| 设置喝水提醒       | 在托盘勾选「每小时提醒喝水」。打卡后重新计时，当天满 8 杯后就不再提醒                      |
| 设置小憩提醒       | 在托盘单独勾选「每 45 分钟提醒小憩」。点月亮或接受小憩邀请会重新计时                       |
| 忙的时候           | 气泡出现时选「10 分钟后」，或等它在 20 秒后自动收起。喝水需要自己点击确认                  |
| 给其他窗口让路     | 在托盘隐藏桌宠或打开整窗「鼠标穿透」。选「显示桌宠并恢复交互」即可恢复                     |
| 换屏后找不到小满   | 在托盘点「找回桌宠位置」，或重新启动应用唤回已有实例                                       |
| 完全退出           | 在托盘点「退出小满日常」                                                                   |

小满每天第一次出现时会按本地时间打招呼，工作间隙偶尔伸懒腰。完成待办并保存后会收到小满的庆祝。小憩期间保持安静。系统开启减少动态效果时，桌宠用静态姿势反馈。

喝水提醒默认关闭；动一动邀请默认开启，已有显式关闭设置保留。开关保存在本机。动一动复用45分钟小憩调度，接受、稍后和跳过不会重复打扰；隐藏所有窗口或睡眠长间隔不积累邀请。完全退出后再次打开，会重新计算提醒时间。详见[节奏陪练](../../docs/exercise.md)。

## 日常冒险

1. 双击桌宠回到小屋。点「记任务」，给临时任务起个名字就能添加。也可以选择每日重复、计次或手动累计分钟，展开「达标奖励」调整人生、属性和技能经验。
2. 选择内置模板，或用「导入 JSON」打开外部 Agent 生成的[任务文件](../../docs/task-templates.md)。确认前可以修改。勾选「存为模板」后，下次可以复用。
3. 完成后点左上角头像。六项属性分别升级，点属性筛选关联技能，再点一次取消筛选。技能在首次获得经验时发现，也能提前登记初始等级。点时钟查看按日期分组的经验和更正记录。
4. 每天前八杯水各加 5 点人生和健康经验，第八杯再加 10 点人生经验。首次达标会收到水滴摆件。只开着桌宠也能获得，回到小屋可以拆礼物或跳过。点桌上的水滴或星标，能查看纪念日期和重看送礼。撤销打卡会更正经验，已获得的摆件保留。

## 外部 Agent

v0.3.4 的小屋会自动接收[本机 CLI](../../docs/cli.md) 的任务更新。CLI 与桌面端分开安装，共用下方存档。旧版桌面端运行期间请勿混用写入命令。桌面与 CLI 同时修改任务时，如果小屋检测到旧版本，会保留 CLI 已提交的数据并提示重试。

## 存档

每台电脑有一份独立的 SQLite 存档。托盘、桌宠和小屋共用杯数，任务和经验也会保留。可以离线使用；连接同步服务后交换绑定后的新进度，不自动合并旧历史或浏览器原型记录。可在设置中导出一致备份并预览恢复，详见[备份与恢复](../../docs/sync.md#备份与恢复)。手动复制数据库前请先从托盘完全退出。

- Windows 存在 `%APPDATA%\com.oncew.pokelife\life.sqlite3`，CLI 默认使用同一目录。
- macOS 存在 `~/Library/Application Support/com.oncew.pokelife/life.sqlite3`。

本轮统一应用标识；系统视为新应用，不探测、复制或修改旧应用数据。需要已有进度时使用现有云同步。

首次打开 v0.2 存档时自动升级到数据库版本 2，保留旧任务、历史杯数和人生等级。升级前建议先备份，回退旧程序需要恢复旧版备份。旧记录不追发达标奖励或摆件，升级后首次达标才会收到。详见[经验迁移](../../docs/adr/0012-native-grants.md)。

数据库将生活事件和当前状态放在同一事务内写入。音量、提醒开关和窗口位置存在单独的设备设置表。下次启动会恢复可交互的桌宠。设计见[桌面陪伴](../../docs/adr/0006-desktop-companion.md)和[本机存档](../../docs/adr/0007-local-first-saves.md)。

## 从源码运行

准备 Node.js 22.12+、pnpm 10.28.2 和稳定版 Rust。Windows 需要 MSVC C++ 构建工具、Windows SDK 和 WebView2。macOS 需要 Xcode 命令行工具。详见 [Tauri 开发环境](https://v2.tauri.app/start/prerequisites/)。

如果本机没有全局 Rust，可在仓库外准备一份工具链并只对本次命令生效，不要改全局环境：`CARGO_HOME` 指向工具链的 `cargo` 目录，`RUSTUP_HOME` 指向 `rustup` 目录，并把 `cargo\bin` 加进 `PATH`。本机验证使用 `D:/oncew/poke_life/.local-tools` 下的 Rust 1.101.0，并额外设置 `CARGO_BUILD_PIPELINING=false` 与 `-j 1` 以避开本机的 metadata stub 报错。

在仓库根目录运行以下命令。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Tauri 启动 Vite 开发服务器，使用 `127.0.0.1:1420`。入口为 `pet.html` 和 `index.html`。两个页面均依赖 Tauri 的原生接口。单独执行 `pnpm web` 会把生产前端构建到 `apps/desktop/dist/`。桌面版应用标识为 `com.oncew.pokelife`。运行开发版前请退出已运行的正式版，以免触发单实例逻辑。

## 测试与打包

从仓库根目录执行以下命令。

```sh
pnpm check
pnpm web
cargo fmt --all --manifest-path apps/desktop/src-tauri/Cargo.toml --check
cargo clippy --workspace --locked --manifest-path apps/desktop/src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --workspace --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
```

Windows x64 当前用户安装包会生成到 `apps/desktop/src-tauri/target/release/bundle/nsis/`。

```sh
pnpm build --bundles nsis
```

外观验收有两套隔离脚本，都不接触玩家存档：`node scripts/prepare-appearance-qa.mjs` 准备合成 Web 页面，`node scripts/check-appearance-qa.cjs` 跑 Web 侧检查；`node scripts/prepare-native-appearance-qa.mjs` 生成独立标识的原生 QA 构建，`node scripts/check-native-appearance-qa.cjs` 跑原生侧检查。证据见 [v0.6.0 验收记录](../../docs/verification/v0.6.0.md)。

在 Mac 上生成 Apple Silicon 和 Intel 通用的 DMG。

```sh
rustup target add aarch64-apple-darwin x86_64-apple-darwin
pnpm build --target universal-apple-darwin --bundles dmg
```

[Checks](../../.github/workflows/check.yml) 在 PR/main 自动检查。[Release](../../.github/workflows/release.yml) 从 `v*` 标签或 main 手动构建同一 SHA 的 Windows x64 NSIS、正式签名 Android 通用 APK 和 Linux amd64 服务端镜像归档，全部验证后统一发布；生产切换继续暂停。Node.js 一条命令、secrets 和限制见[发布指南](../../docs/release.md)。Windows 尚无 Authenticode 签名，macOS 可本地构建，未纳入这套双端发布；透明桌宠在 macOS 使用私有 API。

## 更新桌宠动作

修改 `packages/game-renderer/src/actors.ts` 中的 `poseForPet` 后，在根目录运行 `pnpm --filter @poke-life/desktop export:pet`，再检查生成的 `pet.webp`。导出工具使用已安装的 Edge（Windows）或 Chrome（Mac），可用环境变量 `PET_BROWSER` 选择 Playwright 浏览器通道。导出仅在开发时运行。
