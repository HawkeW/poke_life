# 统一 2D/3D 资源契约与本地资源包导入

v0.6.0 的目标恢复为：主房间默认使用 3D `runWorld` 工位，2D 像素小屋作为可选 renderer；切换 renderer、人物、画风或房间时，等级、经验、任务、记忆、进行中状态、存档与同步保持不变，3D 小星球出门/返回继续可用。本 ADR 记录为此确立的架构边界，并取代 [ADR 0025](0025-appearance-packs.md) 中「像素小屋替代默认 3D 工位」与「不开放外部包导入」两项阶段性结论；人物资源不是玩家身份、外观偏好不同步、动作回退链与图片回退原则继续沿用。

## 版本化共用契约（schemaVersion 2）

- `packages/contracts/src/pack.ts` 定义 `schemaVersion: 2` 的唯一清单模型：公共部分声明稳定 ID、人物身份（`people[].identity`）、动作语义与回退链、交互 kind、场景槽位、家具槽位、房间锚点；renderer 专属 payload 分置于 `renderers['2d']` 与 `renderers['3d']`，不得自创动作或静默混用字段（全部 `strictObject`）。
- 2D payload：精灵帧图（`frame`、行列、透明、朝向、镜像、`anchor`/`seat`、按动作的 clip 行/帧数/帧率）、房间底图与可选 `layers`（back/front 分层）、家具归一化遮挡矩形。
- 3D payload：GLB 模型路径或内置程序化适配器（`human-v1` / `office-v1`，二者互斥）、命名动画 clip（`start/end/fps`，名称必须映射到共用动作）、命名 anchor 节点、家具世界坐标与变换。
- 外观偏好升级为 `version: 2` 并新增 `renderer: '3d' | '2d'`，默认 `3d`；旧 `version: 1` 偏好迁移到 3D 并保留原人物/画风/房间。存储键从 `appearance.v1` 迁移到 `appearance.v2`，不改动任务、事件、经验、同步游标或数据库版本。

## 统一行为接口与加载器

- `packages/game-renderer/src/adapter.ts` 定义 `WorldAdapter`（`setAppearance / show / grow / ownGift / deliver / reset / setTime / goOutside / dispose`）；3D `runWorld` 与 2D `runPixelHome` 均实现该接口，`Room.vue` 只通过它调用行为，不按渲染器复制交互逻辑。2D 出门复用同一 3D 小星球 `runWorld` 与 `makePlanet`。
- `packs.ts` 的 `buildRegistry` / `resolve` 是唯一资源解析入口：已启用导入包优先于官方包，按人物、画风、房间、体型与 renderer 匹配；失败回退官方默认并返回警告；官方 `manifest.json` 与内置常量走同一 schema 与 loader。3D GLB 通过 `model.ts` 加载并保留命名 clip/节点，按共用回退链选动作。
- 设置页预览与保存共用按草稿 renderer 解析的 `loadPreview`：3D 选择按 3D payload 解析；无 2D 图时明确提示「该包无 2D 预览」并保留选择，保存写回同一解析结果，避免渲染器专属包被静默替换为官方默认。
- 程序化 3D 场景保留为内置适配器，但必须有清晰 pack 边界：清单显式写 `builtin`，GLB 资源改写 `file`，两者不可混用；GLB 房间不会自动保留被替换的 builtin 家具。

## 本地 `.pokepack` 导入边界（Rust）

- ZIP 解析、清单语义校验与文件字节校验全部在 Rust（`packs.rs`）完成，不把未信任的 ZIP 交给前端或脚本；前端仅通过 `native.ts`/`services/packs.ts` 的 typed invoke 读取已校验的清单与资源字节。
- 校验覆盖 schemaVersion、稳定 ID 与保留 ID、路径穿越/绝对路径/反斜线/重复/目录/符号链接/加密条目、文件数量与大小/总解压/压缩比、MIME 与扩展名、SHA-256 与实际字节、PNG 结构与尺寸、GLB 结构（必须同时包含 JSON 与 BIN 块，拒绝仅 JSON 模型）与声明 clip/节点、缺失与未引用文件、动作回退（`idle` 必需）与 renderer 兼容；禁止 SVG、HTML、URL 与任何脚本入口。
- 导入原子化：先解析校验，再写 staging 目录，后原子替换目标目录并更新设备设置中的已安装列表；失败回滚，不改变当前外观、已安装包或旧包文件。已安装列表在设备设置中损坏时记录警告，从 `packs/<id>/manifest.json` 恢复后写回，不静默清空。包文件持久化在应用数据目录 `packs/<id>/`，启用状态本地持久化、不进入同步与游戏事件。
- 卸载删除目录并移除列表；已保存选择若仍指向缺失包，加载器按统一回退链显示官方默认，保留选择以便重新启用/重装后恢复。

## 后果与限制

- 官方最终素材（v0.6.0）已由 MiniMax-M4 会话产出的确定性脚本接入：`pixel_a2.py` 生成 A2 精致像素精灵、960×540 房间与前景层，`models3d.py` 生成 3D 人物/房间/家具 GLB，`glbkit.py` 写出 GLB，统一由 `make-appearance.py` 重建；官方 3D 槽位全部由 `builtin` 切为 `file`，`human-v1` / `office-v1` 程序化适配器保留给外部包与未替换槽位。已知遗留：GLB accessor `min`/`max` 元数据长度/数值不符合 glTF 2.0，另有动画输出 bufferView target、椅脚法线和两房侧墙问题，待 M4 修正写出器和建模脚本后重新生成，详见 `docs/verification/v0.6.0.md`。
- Three.js r180 会把 POSITION extrema 用于包围盒和包围球，错误边界会提前排除射线命中。Rust 导入检查不验证这些极值。官方与导入包统一在 `loadGlb` 内从顶点重算两种几何边界，每次加载对共享几何只做一次，代价是加载阶段增加线性扫描。此防护不修改源字节，也不能代替 glTF 合规检查。
- 交互命中当前人物，临时动作结束回到 GLB 的 idle 回退链。遵循 [ADR 0011](0011-reward-presentation.md)，奖励入账与桌面展示分离。送礼道具独立于可隐藏的程序化房间，专用摆件槽随展示状态切换，外包的交互锚点不决定奖励归属。
- 外部 GLB 人物当前只替换室内 3D 人物；出门小星球仍用内置程序化人物，若需替换需另行扩展契约。
- 资源包只做视觉与交互语义替换，不提供脚本、插件或玩法扩展；玩法扩展仍受 [ADR 0001](0001-controlled-package-extensions.md) 约束。
