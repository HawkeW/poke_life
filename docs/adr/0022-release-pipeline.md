# 0022 — 统一标识与双端发布入口

状态：接受。

应用标识统一 `com.oncew.pokelife`，覆盖 Tauri、Android namespace/applicationId、受控 Kotlin 模板、
生成项目覆盖和 CLI 默认数据目录。包名变化视为新应用，不新增旧数据探测、迁移或同步触发。

使用 Node.js `.mjs` 发布入口，避免绑定 PowerShell。模式必须显式给出，版本必须与源配置一致。
本地打包不操作远端；正式发布验证干净提交与检查后原子推送 main/标签，并等待同一套 Actions 脚本。
Windows/Android builder 分离，Android 私钥仅在受保护 environment 的构建步骤可用。
两个 builder 校验实际产物并记录提交与 SHA-256，单独发布 job 重新校验后创建完整草稿再公开。
版本互斥和拒绝覆盖处理重复触发，失败草稿由维护者检查处理。

macOS 自动发布及 Windows Authenticode 不在本次范围。服务端保留独立显式入口，客户端发布不部署服务。
操作、秘密名、验证范围与故障恢复见 [发布指南](../release.md)。
