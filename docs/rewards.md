# 奖励结构草案

[初始等级与实际经历的区别](progression.md#初始等级能解锁什么)、[奖励自动入账、领取仪式独立编排](adr/0011-reward-presentation.md)和物品的三种持有方式已确认。下文包含后续版本的设计示例。[v0.3 交付范围](progression.md#v03-交付范围)单独列出。

## 内容包和个人世界各保存什么

| 数据 | 谁维护 | 回答的问题 |
| --- | --- | --- |
| 奖励规则 RewardRule | 基础游戏、内容包或玩家 | 满足什么条件，给什么，能给几次？ |
| 结算记录 RewardGrant | 个人世界 | 哪次行为用了哪版规则，实际给了什么？ |
| 获得的内容 | 个人世界 | 现在能使用什么，拥有哪些物品，哪些剧情可以开始？ |
| 领取仪式 RewardPresentation | 创作者 | 何时、在哪里、通过什么互动展示这份奖励？ |
| 仪式进度 PresentationProgress | 个人世界 | 哪一笔奖励的仪式还在等待玩家体验？ |

例如，摄影工作室的使用资格只需要指向对应功能。首次办展奖杯则需要自己的实体身份、关联经历和外观快照。玩家把奖杯搬到新房间，只修改摆放信息，保留原结算记录。

## 物品与人生纪念

创作者在物品定义中选择持有方式。奖励规则引用物品定义，个人世界按对应方式保存结果。

| 持有方式 | 例子 | 个人世界保存什么 |
| --- | --- | --- |
| 按数量累计 | 花种 | 同一物品的总数，每次增减可追溯到结算记录 |
| 逐件保存 | 首次办展奖杯 | 每件物品的实例标识、来源、可选的纪念关联、位置和资源快照引用 |
| 永久解锁 | 工位配色 | 已解锁的定义标识，重复获得不会增加份数 |

人生纪念单独记录发生了什么、何时发生。一次办展可以关联奖杯和纪念照片，也可以只留下经历。需要在场景中展示物品时，由物品定义引用预制体。挪动奖杯只更新原实例的位置。

## 规则草图

规则可以由编辑器和外部创作助手共同读写。下列 TypeScript 表示拟议的 JSON 结构。正式实现时用 Zod 校验，并从校验规则推导类型。

```ts
type GrowthTarget =
  | { kind: 'life' }
  | { kind: 'attribute' | 'skill'; id: string }

type Effect =
  | { kind: 'xp'; target: GrowthTarget; amount: number }
  | { kind: 'item'; item: string; quantity: number }
  | { kind: 'achievement' | 'title' | 'storyAvailable'; ref: string }

type RewardPresentation =
  | { kind: 'feedback'; cue: string }
  | { kind: 'scene'; scene: string; sequence: string }

type PresentationProgress = {
  grantId: string
  presentation: Extract<RewardPresentation, { kind: 'scene' }>
  status: 'pending' | 'seen' | 'skipped'
}

type RewardRule = { id: string; version: number; presentation?: RewardPresentation } & (
  | {
      when: 'level'
      target: GrowthTarget
      atLeast: number
      unlock: string[]
    }
  | {
      when: 'event'
      event: string
      limit: 'oncePerWorld' | 'oncePerDay' | 'oncePerEvent'
      effects: Effect[]
    }
)
```

等级规则只能声明使用资格。技能必须已经发现或主动登记。新登记、升级和首次启用内容包时，按当前等级逐条检查门槛。重复检查只保留同一功能的一份资格。已有技能统一引用[技能库](adr/0010-shared-skill-library.md)中的身份。

事件规则匹配有明确含义的世界事件。通过任务完成或经历登记记录办展时，都产生同一种办展事件，并保留不同的记录来源、实际发生时间和登记时间。剧情奖励只开放剧情入口，玩家可以稍后进入。

## 首次摄影展

```json
{
  "id": "photo:reward/first-exhibition",
  "version": 1,
  "when": "event",
  "event": "photo:event/exhibition-held",
  "limit": "oncePerWorld",
  "presentation": {
    "kind": "scene",
    "scene": "base:scene/office",
    "sequence": "photo:sequence/cat-delivers-cup"
  },
  "effects": [
    { "kind": "achievement", "ref": "photo:achievement/first-exhibition" },
    { "kind": "item", "item": "photo:item/exhibition-cup", "quantity": 1 },
    { "kind": "storyAvailable", "ref": "photo:story/visitor-letter" }
  ]
}
```

奖杯、成就和剧情各自有定义。规则通过[稳定的资源引用](adr/0004-content-dependencies.md)组合它们。发奖时记录实际生成的实例标识，按[资源快照规则](adr/0003-shared-resource-snapshots.md)保留纪念品外观。

## 领取仪式的运行方式

建议区分即时反馈和场景仪式。喝水飘字等即时反馈只在当下显示，离线期间不积压。场景仪式随奖励结算保存一条待体验记录，按结算标识去重。未配置仪式的奖励照常入账。

| 场景 | 奖励归属 | 仪式进度建议 |
| --- | --- | --- |
| 只开着桌宠时获得新家具 | 家具已进入物品栏，可以直接使用 | 下次进入工位时出现快递箱 |
| 玩家在拆箱前已经摆好家具 | 保留同一个实体及其位置 | 拆箱只展示获得记录，不移动或复制家具 |
| 小橘送奖杯时退出应用 | 奖杯、成就和剧情入口都已保存 | 保持待体验，返回工位后可重看或跳过 |
| 仪式依赖的内容包已停用 | 保留奖励，依赖原包的剧情可暂停 | 用基础游戏的纪念卡展示原结算明细 |
| 重看送礼动画 | 仍只有一座奖杯 | 保持已观看，不推进剧情 |

## 结算与更正

每次事件发奖保留结算标识、个人世界标识、规则标识与版本、来源事件、结算时间、实际发放明细和产生的记录标识。经验明细关联[经验流水](adr/0009-experience-ledger.md)。多项效果在同一事务中写入，提交后再通知桌宠和小屋。

同一世界、同一稳定规则标识下，按限制选择去重范围。首次办展按整个世界，每日八杯达标按事件发生时的本地日期，单杯基础奖励按打卡事件标识。每日前八杯的限制由任务进度判断。规则版本仅供追溯，升级规则不会刷新首奖。

撤销误打卡时保留原记录，追加关联的更正记录。撤销使进度从八杯退回七杯后，当日达标奖励失效。重新达标可以恢复一次有效奖励。v0.3 的水滴摆件记录第一次达标时刻，误操作更正后仍然保留，后续达标不会再发一件。其他纪念品已摆放或剧情已推进时的更正方式仍需讨论。
