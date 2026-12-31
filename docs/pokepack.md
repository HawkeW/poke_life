# .pokepack ZIP 输入规范 v1（预留，尚不提供导入入口）

根目录包含 UTF-8 `manifest.json` 和 manifest 引用的 PNG。可验证官方示例在 `apps/desktop/public/packs/official/`；生成命令为 `python apps/desktop/tools/make-appearance.py`（需要 Pillow）。`packages/contracts/src/appearance.ts` 为字段与兼容性约束的唯一校验定义；官方 TypeScript 声明由同一脚本生成。

稳定 ID 使用小写命名空间字符串，manifest 有独立 schemaVersion 与语义资源版本。人物声明体型；每个人物画风组合声明透明 PNG 帧宽高、行列、帧率、向右方向与向左镜像支持、脚底和座位锚点。idle 必需；walk、sit、work、rest、sleep 支持回退。官方示例完整提供六类动作。房间画风与人物体型匹配，家具声明锚点及归一化遮挡矩形，渲染器在人像后重绘前景遮挡。

未来 ZIP 阅读器必须在提取前拒绝绝对路径、反斜线、路径穿越、重复条目、符号链接、加密条目、非 PNG 文件与脚本；禁止任何执行入口。最多 512 个文件，manifest 最大 256 KiB，单文件最大 16 MiB，总解压大小最多 64 MiB，压缩比最多 100；先检查中央目录与实际解压字节，再解码，拒绝尺寸不符、非透明人物帧和超预算资源。当前 inventory 校验器验证路径、文件数量、引用及配置，未来 ZIP 阅读器还需实现字节、压缩比和透明通道检查，不应将现有 inventory 校验器当成完整 ZIP 安全边界。

官方加载器验证实际图像尺寸，限制本地官方路径并提供加载超时和默认资源回退。未来外部输入必须先通过上述边界，再使用相同 schema 和解码流程；禁止外部 URL、SVG、HTML 和脚本。
