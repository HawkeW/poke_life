# .pokepack ZIP 资源包规范 v2

`.pokepack` 是本地 ZIP 资源包，用于替换人物形象、动作、房间和家具，并同时服务 3D 与 2D 渲染器。官方资源 `apps/desktop/public/packs/official/` 与导入的外部包使用同一份清单契约和同一个加载器；官方 3D 槽位现全部指向 GLB `file`，程序化 `builtin: "human-v1" | "office-v1"` 适配器仍保留在包边界内，供外部包或未替换槽位使用。

- 契约唯一校验定义：`packages/contracts/src/pack.ts`（`schemaVersion: 2`），并有 `packages/contracts/src/pack.test.ts` 覆盖。
- 原生导入与字节校验：`apps/desktop/src-tauri/src/packs.rs`（Rust 侧独立镜像 schema，不依赖前端校验）。
- 加载与解析：`packages/game-renderer/src/packs.ts`、`appearance.ts`、`model.ts`；统一行为接口 `adapter.ts` 的 `WorldAdapter`。
- 可导入的外部测试 fixture：`fixtures/pokepack/test-replace.pokepack`（由 `node scripts/make-test-pack.mjs` 生成，覆盖人物、动作、房间、家具替换和 GLB）。

## 目录与入口

ZIP 根目录必须包含 `manifest.json`，其余条目只能是 manifest `files[]` 声明且被引用的 `.png` / `.glb` 相对路径文件。桌面端入口：小屋 → 设置 →「资源包」：选择 `.pokepack` 文件导入、查看已安装列表、启用/停用、卸载；重启后从应用数据目录恢复。

- 安装位置：应用数据目录 `packs/<id>/manifest.json` 与资源文件；已安装列表和启用状态持久化在存档的设备设置表（不进入游戏事件、经验或同步）。
- 导入原子化：先完整解析与校验，再写入临时 staging 目录，成功后原子替换目标目录并更新已安装列表；任一步失败都回滚，不改变当前外观、已安装包列表和旧包文件。
- 卸载删除 `packs/<id>/` 并移除列表；若当前外观仍引用该包，渲染器回退到官方默认并给出提示，原选择保留以便重新启用后恢复。
- 停用不删除文件，只让加载器跳过该包；启用后恢复。
- 已安装列表损坏（无法解析为已安装记录数组）时不会静默清空：Rust 记录警告，从 `packs/<id>/manifest.json` 恢复可用包并写回设备设置（恢复项默认启用，时间戳取目录 mtime）。

## manifest 结构（schemaVersion 2）

公共声明（与渲染器无关）：

- `id` 稳定包 ID（小写 `[a-z][a-z0-9.-]{2,95}`，`official.home` 为官方保留，外部包不可使用）；`version` 语义版本 `x.y.z`；`name`、`license`。
- `people[]`：`{ id, name, body, identity }`。人物是身份而非图片，`identity` 标识同一人物，换画风/模型不改变身份与进度。
- `styles[]`：`{ id, name, scale: 'coarse' | 'fine' }`。
- `interactions[]`：`{ id, kind, label, slot?, anchor?, node? }`。`kind` 只能是 `drink, cat, exit, souvenir, flower, person, office, walk, surface, sea, travel`；`slot` 引用场景或家具槽位，`node` 引用房间 3D 节点。
- `slots.scene[]`（`room` / `planet`）与 `slots.furniture[]`（`desk, sofa, bed, lamp, plant, cat, cup, souvenir, decoration`）。
- `sprites[]`：`{ person, style, body, renderers: { '2d'?, '3d'? } }`。
- `rooms[]`：`{ id, name, anchors: { idle, walk, sit, work, rest, sleep }, furniture[], variants[] }`；家具槽位含公共 `anchor`、`occludes` 与两套 renderer payload；房间 `variants[]` 按 `{ style, body, renderers }` 声明画风/体型。
- `files[]`：`{ path, sha256, bytes, mime }`，必须精确覆盖所有被引用文件，未引用/重复/缺失都会被拒绝。

动作语义共用：`idle, walk, sit, work, rest, sleep, drink, wave, yay, stretch, cat`。回退链固定为 `work→sit→idle`、`rest→sit→idle`、`sleep→rest→sit→idle`，其余 `→idle`；`idle` 必需。3D 动画 clip 名为动作名或以 `<动作>-` 开头（如 `walk-loop`），未知语义会被拒绝。

renderer 专属 payload：

- `2d` 人物：`{ file, frame: [w,h], columns, rows, transparent: true, directions: ['right'], mirrorLeft: true, anchor: [u,v], seat: [u,v], clips: { idle, walk?, ... } }`。PNG 实际尺寸必须等于 `frame[0]*columns × frame[1]*rows`；每个 clip 声明 `row, frames, fps`，不得越出图集。`idle` 必需，其余按回退链缺省回退。
- `2d` 房间变体：`{ file, size: [w,h], layers?: [{ id, file, size, order: 'back'|'front' }] }`；PNG 实际尺寸必须等于声明尺寸；家具 `2d` payload 为归一化遮挡矩形 `rect: [x,y,w,h]`。
- `3d` 人物：`{ file?, builtin?, clips: [{ name, start, end, fps }], nodes: { nodeName: [u,v] } }`。`file` 与 `builtin` 必须且只能二选一（内置适配器仅 `human-v1` / `office-v1`）；GLB 必须包含声明名称的 animation 与节点。
- `3d` 房间变体：`{ file?, builtin?, nodes: { ... } }`，同样二选一；`nodes` 用于交互/热点锚点。
- `3d` 家具：`{ file?, builtin?, position: [x,y,z], rotation?, scale?, node? }`，`file` 与 `builtin` 二选一；`node` 必须存在于 GLB 节点中。

## 安全与完整性边界（Rust 导入器）

导入在提取前和提取后依次检查，任何失败都不落地：

1. ZIP 结构：仅支持非分卷、非 ZIP64、单磁盘；条目数 1–512；拒绝加密（通用标志位 bit0/bit1）、符号链接/特殊文件类型、目录条目、重复名称、反斜线、绝对路径与路径穿越、非法压缩方式（仅 stored/deflate）。
2. 尺寸预算：manifest ≤ 256 KiB；单文件 ≤ 32 MiB；总解压大小 ≤ 64 MiB；压缩比 ≤ 100；读取时限制解压上限，实际输出长度与 CRC32 必须匹配条目声明。
3. 路径与类型：所有路径必须匹配相对安全路径规则（仅 `[a-zA-Z0-9_-]` 段与 `.png` / `.glb` 扩展名）；MIME 必须与扩展名一致；禁止 SVG、HTML、脚本、外部 URL；不提供任何执行入口。
4. 清单语义：`schemaVersion === 2`、保留 ID、ID 正则、数量上限、引用完整性、槽位类型、矩形/锚点范围、动作回退与 `idle`、画风/体型匹配、`builtin` 白名单、未引用/缺失/重复引用检查。
5. 文件字节：逐文件校验大小、SHA-256，再按类型解码校验：
   - PNG：签名、块 CRC、IHDR（8 位 RGB/RGBA，≤4096）、IEND 完整、zlib 数据可解码；实际宽高必须与 manifest 声明一致。
   - GLB：`glTF` v2 头与总长度、必须同时包含 JSON 与 BIN 块（拒绝仅 JSON 的 GLB）且块 4 字节对齐、`asset.version` 2.x、声明的动画 clip 名与节点名真实存在。
6. 不改变现状：无效包导入失败时已安装列表、当前外观、已保存选择与进度均保持不变（单元测试与隔离 Web/原生 QA 均验证）。

说明：读取已安装包时还会再次校验文件大小与 SHA-256；GLB/PNG 通过原生命令以 base64 传入前端并转为 blob URL，不向包暴露独立 URL 或网络访问。

## 加载顺序与回退

- 注册表顺序：已启用的导入包（按安装顺序）在前，官方 `official.home` 在后；同名包 ID 冲突或校验失败会被跳过并记录警告，不阻塞应用启动。
- 解析选择 `(person, style, room, renderer)`：按注册表顺序寻找同时支持该人物、画风、房间、体型与 renderer 的包；找不到则回退到官方默认外观并返回中文警告；若官方默认资源也损坏，加载器会报告错误而不是显示空白。
- 官方包：桌面端优先 `fetch('/packs/official/manifest.json')`，失败时使用打包进代码的 `officialManifest` 常量；两者都经过同一个 `packSchema` 解析与同一 loader。
- 设置页预览与保存：`loadPreview` 按草稿 `renderer` 解析（3D 选择用 3D payload）；仅 3D 包无法显示 2D 预览时明确提示「该包无 2D 预览」并保留选择，保存写回同一解析结果；2D 图片损坏仍回退官方默认。
- 动画回退：2D 与 3D 共用同一回退链，行为逻辑经 `WorldAdapter`（`setAppearance / show / grow / ownGift / deliver / reset / setTime / goOutside / dispose`）调用，不按渲染器分叉。

## 官方资源现状与资产制作

**合规检查**　官方 10 个 GLB 已修复 POSITION 和动画时间极值、动画输出 bufferView target 与椅脚法线，[严格复验](verification/v0.6.0-assets.md)为零错误、零警告。`pnpm check` 对官方原始字节运行 Khronos 验证器。外包仍需作者自行严格校验，Rust 导入只做上述结构和声明检查，运行时另从顶点重算几何边界。

官方最终素材（v0.6.0）由 MiniMax-M4 会话产出脚本生成，并统一经 `python apps/desktop/tools/make-appearance.py` 确定性重建（Pillow 12；连续两次重建与工作树逐字节一致）：`pixel_a2.py` 绘制 A2 精致像素精灵、960×540 房间底图与 `a2-*-front.png` 前景层；`models3d.py` 建模并关键帧化 3D 人物、房间与家具；`glbkit.py` 写出 glTF 2.0 二进制 GLB（内嵌 baseColor/ORM 贴图、无外部 URI）。清单中 4 个 sprite 的 3D、2 个房间各 A1/A2 共 4 个变体的 3D 与 6 类家具共 12 处引用均为 `file`（`models/person-{sunny,river}.glb`、`models/room-{sunset,moon}.glb`、`models/{desk,sofa,cup,cat,plant,souvenir}.glb`），A2 房间带 `order: "front"` 前景层。精确规格、实测哈希与遗留项见 [v0.6.0 验收记录](verification/v0.6.0.md)；资产规范见 [v0.6.0 资产 Brief](v0.6.0-asset-brief.md)。
