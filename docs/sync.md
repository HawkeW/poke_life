# 存档同步 · v0.4.2

本版同步绑定后的喝水打卡、撤销、对应经验、水滴纪念品、领取仪式，以及绑定后新建的任务、模板和技能。桌面应用关闭小屋后仍可同步，Android 在前台保持连接，CLI 独立补传。音量和提醒设置留在本机。后续版本见[路线图](v0.4-roadmap.md)。

## 启动同步服务

在仓库根目录任选一种方式。自行部署的管理员通过命令行创建账号，服务不提供公开注册。将示例名 `player` 换成自己的用户名，按提示输入密码，长度 12 至 256 个 UTF-8 字节。非交互环境可为 `add-user` 提供指向密码文件的 `LIFE_PASSWORD_FILE`。

### 使用 Rust

```sh
cargo run --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-server -- add-user player
cargo run --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-server
```

默认监听 `127.0.0.1:3840`，数据库位于当前目录 `life-server.sqlite3`。可用 `LIFE_LISTEN` 和 `LIFE_DB` 指定地址和文件路径。两条命令要用同一份服务端数据库。

### 使用 Docker Compose

```sh
docker compose build sync
docker compose run --rm sync add-user player
docker compose up -d sync
curl http://127.0.0.1:3840/health
```

Compose 将服务端数据库保存在 `life-data` 卷，主机只开放回环地址。健康检查应返回 `ok`。重启容器后用原账号再次登录，确认能读到此前的记录。备份时保留数据卷。

## 连接设备

1. 打开小屋的设置，展开「存档同步」，输入服务地址和账号密码。仅在本机调试时使用 `http://127.0.0.1:3840`。
2. 另一台设备可以登录同一账号，也可在已登录设备点「配对新设备」，在新设备选择「用配对码」。配对码两分钟内可用一次，再次生成会替换上一枚。
3. 联网时点「退出本机授权」撤销本机令牌，其他设备继续使用。退出后本机仍属于原账号，新增记录先留在本机，重新登录原账号后继续同步。换账号或换服务前请保留独立的存档副本，本版没有切换世界功能。
4. 状态显示上次成功同步时间和待确认条数。WebSocket 不可用时仍会定时拉取。网络恢复后可点「立即同步」重试。

跨机器使用时，服务地址应为可信的 HTTPS 地址，反向代理需要支持 `/v1/updates` 的 WebSocket 升级，并转发 Authorization 头。后端仅提供 HTTP。请将它置于受控网络或具备 TLS 和登录限流的代理后。Android USB 调试可用 `adb reverse tcp:3840 tcp:3840` 连接同一台开发机，两端都填写相同的本机地址。调试完成后用 `adb reverse --remove tcp:3840` 取消映射。

服务端使用 Argon2id 验证密码，保存设备令牌摘要。客户端把独立设备令牌保存在应用数据目录的 SQLite 内，未接入系统凭据库。不要分享数据库、密码文件或配对码。公开部署前需审查访问控制、限流和备份保护。参考 [OWASP 密码存储指南](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)和[会话管理指南](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html)。

## 存档兼容与边界

首次绑定前，退出应用和 CLI，备份各自的 `life.sqlite3`，并升级桌面、Android 和本机 CLI。打开数据库时按需新增 `water_ops` 表，首次绑定时在同一事务内保存服务地址、账号标识和设备授权，并将 SQLite 的 user_version 从 2 升至 3。旧程序会拒绝打开版本 3。降级需恢复绑定前的备份，备份后的本机新进度需要另行保留。

不自动上传或覆盖绑定前的历史。已有杯数、经验和已获得的纪念品留在原设备。若两端已有不同记录，累计经验及首次达标日期可能不同。建议用两个测试存档从同一个新自然日验证。多份历史存档如何合并仍待讨论。

本地保存和待上传操作同事务提交。服务端按账号分配连续序号，重复上传同一事件不会再次结算。只有收到相应序号和相同内容，本机才确认该操作。拉取按页执行，客户端核对服务端给出的杯数、经验和纪念品后再提交整页。重连时仅更新存档，不补播旧的喝水动作。

离线达标后观看或跳过礼物，会携带原奖励候选标识同步领取意图。如果并发撤销使
服务端暂未达标，意图会持久保留，但不会提前生成摆件或发奖。后来达标时，原候选
与最终首次奖励映射到同一份礼物，各端收起提示。同步 JSON 新增的 `grant` 引用和
`earned` 状态兼容旧存档字段缺失；没有引用的旧领取事件保持原回放结果。本轮修复
需要同时更新服务端和客户端，旧的 v0.4.0 调试 APK 不包含这些修复。

## 回归验证

### v0.4.2 并发更正与反馈

负增量更正会指向原始进度记录并设置其有效数量，两端重复更正同一记录不会重复
扣减。目标不存在、属于其他任务或超过原值时整批拒绝；乱序页会回滚且不推进
游标。更正导致奖励撤回时保留原流水并追加关联冲正，小屋提示查看关联流水。

v0.4.1 的来源缓存从原事件重建，不改写历史；首次任务读写升级到存档版本 5，
旧客户端无法打开，降级恢复备份。在线通知触发的近期远端完成或升级会有简短
桌宠回应，启动、重连及定时补拉不播放历史动画。设备时钟相差较大时也只更新
状态。详见 [ADR 0017](adr/0017-targeted-progress-corrections.md)。

### v0.4.1 任务与 CLI

任务操作使用独立 `/v1/tasks` 增量流，与喝水共用设备授权和通知。日常任务按系列及
本地日期确定身份；两端分别记录 40、35 分钟后保留为 75/60，达标只结算一次。
模板按标题识别，技能沿用 UUID，修改模板不会重写既有任务的奖励配置或流水。
已有同步任务的目标和奖励配置保持不变，需要调整时创建新任务。

首次任务同步在事务中将存档版本升至 4。打开 v3 存档会新增空任务队列而不自动
上传历史。绑定前已存在的任务及其本地编辑仍留在本机，绑定后新建任务、日常新
实例、模板和技能变更才纳入同步；引用已有技能时只同步定义。服务端、桌面、
Android 和 CLI 应一起升级，v0.4.0 无法打开 v4 存档，降级须恢复升级前备份。
迁移设计见 [ADR 0016](adr/0016-task-sync-operations.md)。

CLI 在写入前补拉、提交后补传，不依赖小屋常驻。网络失败不撤销本机成功写入，
JSON 的 `sync.pending` 和 `sync.error` 提供状态，下次 CLI 或桌面启动继续补传。

```sh
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-server --test tasks
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-store --test cli
```

### v0.4.0 喝水

```sh
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-server --test water
```

测试使用临时目录、两个独立本机存档和回环端口。设备验收按[版本清单](v0.4-roadmap.md#v040)执行。
