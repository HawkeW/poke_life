# Poke Life CLI · v0.4.1

CLI 在本机运行，未连接同步服务时可以离线使用。Windows 和 macOS 各自使用[桌面端的 SQLite 存档](../apps/desktop/README.md#存档)。在桌面设置连接服务后，CLI 也会独立补拉和补传任务，网络失败保留待上传记录。请先备份存档，并一起升级桌面、Android、CLI 和服务端；首次任务同步升级到存档版本 4，旧版本无法打开。

## 安装

在已配置稳定版 Rust、Node.js 22.12+ 和 pnpm 的环境中，进入仓库根目录。

```sh
pnpm install:agent
poke-life --version
poke-life --help
```

安装脚本只构建命令行工具。可执行文件位于 `~/.local/bin/poke-life`，Windows 以 `.exe` 结尾。Codex 技能装到 `$CODEX_HOME/skills/poke-life`，未指定时使用 `~/.codex/skills/poke-life`。如果终端找不到命令，可用绝对路径运行，或把 `~/.local/bin` 加入 PATH。重新打开 Codex 会话以发现 `$poke-life`。更新已有安装用 `pnpm install:agent --update`，会覆盖同名程序、技能正文和界面配置。

也可以下载对应平台的 Actions 产物 `poke-life-agent-*`，解开里面的 `poke-life-agent.tar.gz`，将程序与 `skills/poke-life` 复制到上述位置。CLI 独立于图形安装包。其他 Agent 可直接读取[技能正文](../skills/poke-life/SKILL.md)并调用 CLI。

## 使用

```sh
poke-life task list --today --json
poke-life skill list --json
poke-life task create --file docs/examples/sunset.json --request-id sunset-01 --json
poke-life character status --json
```

新建命令会立即写入一项任务，返回 `task.id`。它不修改模板库。可用 `--file -` 从标准输入读取一份 UTF-8 [任务 JSON](task-templates.md)。将下方的 ID 替换成真实任务标识。

```sh
poke-life task complete <ID> --request-id finish-01 --json
poke-life task progress <ID> --add 15 --request-id study-01 --json
```

- `task list` 返回未完成任务，`--today` 也包括今天已完成的任务。首次按本地日期访问任务时补出当天的日常任务，跨天后要使用新的 ID。内置八杯水进度见 `character status` 的 `cups`，打卡仍通过托盘、桌宠或小屋完成。
- `complete` 将目标直接标为完成，保留已有超额进度，重复完成不会再发奖励。`progress` 只接受计次或分钟任务的非零整数增量。负数更正，实际进度须在 0 至十亿之间，超过目标仍保留。降至目标以下时按原值撤销奖励。
- `skill list` 返回技能库，`discovered` 标明小人是否已发现或登记。已发现技能的经验和等级见 `progress`。角色的总经验和升级进度见 `character status` 的 `life`。
- 写入可带 `--request-id`，推荐用 UUID。每个新操作使用新标识。超时重试时沿用相同标识与参数，`replayed: true` 表示返回此前结果。不同操作复用同一标识将被拒绝。没有标识的创建和累加每次都会执行。
- 成功退出码为 0。加 `--json` 后标准输出为单行 JSON，失败时退出码非零并在标准错误返回 JSON。脚本应检查退出码。
- JSON 的 `sync.pending` 和 `sync.error` 表示待确认操作数及同步错误；本地写入成功而联网失败仍返回成功，后续继续补传。绑定前的历史任务不自动上传或合并。

测试时仅对 CLI 进程设置 `POKE_LIFE_DATA_DIR` 指向独立临时目录，目录里将创建 `life.sqlite3`。桌面端忽略此变量。
