---
name: poke-life
description: 用本机 Poke Life（小满日常）CLI 为玩家创建临时或每日任务、记录进度和完成情况、查询角色经验与技能。适用于玩家明确在小满日常中安排或记录现实活动，不用于项目工单或普通聊天待办。
---

# Poke Life

使用 `poke-life --version` 确认 CLI 可用。找不到命令时检查 Windows 的 `$HOME\.local\bin\poke-life.exe` 或 macOS 的 `~/.local/bin/poke-life`。若缺失，告知用户在 Poke Life 项目根目录执行 `pnpm install:agent`。只操作当前设备的个人世界，不直接读写 SQLite。

## 查询与定位

- 用 `poke-life task list --today --json` 查看进行中与今天完成的任务。根据标题、日期、目标和进度定位唯一的 `tasks[].id`。日常任务每天更换实例 ID。存在多个合理匹配时询问用户。
- 用 `poke-life skill list --json` 查阅技能库。沿用已有名称，包括尚未发现的技能。只有同一能力才能合并。
- 用 `poke-life character status --json` 查看人生等级、六项属性、今日人生经验和喝水杯数。喝水打卡有独立奖励规则，在桌宠或小屋操作。

## 新建

用户要实际添加时先查重，尤其是每日任务。只请求规划、估算或预览时，给出建议，不写入。每项任务生成一个 UTF-8 JSON 对象，最大 64 KiB。使用标准输入或临时文件，避免在项目中遗留个人任务文件。

```json
{
  "title": "学习 Rust",
  "repeat": "daily",
  "mode": "minutes",
  "target": 30,
  "life": 30,
  "attributes": { "学识": 25, "工作": 10 },
  "skills": [{ "name": "Rust", "xp": 20 }]
}
```

七个字段全部必填。标题最多 48 字。临时用 `once`，每日用 `daily`。一次完成用 `check` 和目标 1，计次用 `count`，分钟用 `minutes`，目标为 1 至 10000 的整数。人生、工作、健康、学识、创造、社交、生活分别给经验，范围 0 至 100000。无关属性省略。技能最多 12 项，名称不重复且最多 32 字，每项经验 1 至 100000。无关联时填空对象和空数组。

玩家指定的经验优先。否则按任务规模建议人生经验，微小 5、简单 15、普通 30、较难 60、困难 100。属性与技能独立计算。创建时给出奖励，完成时由游戏自动结算。

```sh
poke-life task create --file task.json --request-id <唯一标识> --json
```

也可用 `--file -` 传入 UTF-8 标准输入。Windows PowerShell 5.1 管道可能改变中文编码，优先写 UTF-8 文件。

## 记录

明确已完成才用 `poke-life task complete <任务ID> --request-id <唯一标识> --json`，这会直接达到目标并保留超额进度。计次或分钟任务的部分进度用 `poke-life task progress <任务ID> --add 15 --request-id <唯一标识> --json`。若用户报告累计值，先减去当前 `plan.value`，仅提交差额。负数用于更正，结果须在 0 至十亿之间，超过目标仍保留。不要将计划时长当作已完成时长。

每次新写入使用新 UUID。命令结果不确定时先查询，必要时用原标识和相同参数重试。遇到标识冲突或目标不明时停止写入并说明情况。非零退出码表示失败，读取标准错误。成功后依据返回的 `task`、`changed` 和 `replayed` 简报结果，重试返回原记录时以最新列表为准。

已连接同步服务的存档会在 CLI 操作前补拉、写入后补传，无需小屋运行。`sync.pending` 和 `sync.error` 报告联网状态；本机成功而联网失败时说明待上传，不将离线视作写入失败而换新请求标识。绑定前历史任务留在原设备，不自动合并。
