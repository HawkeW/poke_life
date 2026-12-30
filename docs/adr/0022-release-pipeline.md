# 0022 — 统一标识与双端发布入口

状态：接受。

应用标识统一 `com.oncew.pokelife`，覆盖 Tauri、Android namespace/applicationId、受控 Kotlin 模板、
生成项目覆盖和 CLI 默认数据目录。包名变化视为新应用，不新增旧数据探测、迁移或同步触发。

使用 Node.js `.mjs` 发布入口，避免绑定 PowerShell。模式必须显式给出，版本必须与源配置一致。
本地打包不操作远端；正式发布验证干净提交与检查后原子推送 main/标签，并等待同一套 Actions 脚本。
Windows/Android builder 分离，Android 私钥仅在受保护 environment 的构建步骤可用。
两个 builder 校验实际产物并记录提交与 SHA-256，单独发布 job 重新校验后创建完整草稿再公开。
版本互斥和拒绝覆盖处理重复触发，失败草稿由维护者检查处理。

`release` environment 仅允许 main 与版本标签，要求所有者手动审核且禁止管理员绕过；私钥只存环境 secrets。
Actions 固定完整提交 SHA。手动默认纯验证，双端汇总校验 job 不使用私钥或受保护环境，发布 job 只在显式选择发布时运行。

macOS 自动发布及 Windows Authenticode 不在本次范围。服务端保留独立显式入口，客户端发布不部署服务。
操作、秘密名、验证范围与故障恢复见 [发布指南](../release.md)。
