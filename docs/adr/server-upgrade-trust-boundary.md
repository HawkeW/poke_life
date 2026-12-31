# 手动服务器升级的身份、恢复与权限边界

固定入口使用 root 拥有、非符号链接且不可由组/其他用户写入的 `/usr/bin/python3.11 -I -B`；不修改系统默认 Python。sudo 仅授权两个固定 wrapper 的显式空参数形式，兼容 1.9.5p2。升级身份以单行 ASCII stdin 传递，限 171 字节、10 秒并要求 EOF，严格拒绝附加输入及旧参数形式；Python 在取得锁或写状态前解析。SSH 命令固定，不拼接身份字段。旧参数工作流与新入口不兼容，必须协调更新且不能批准旧等待运行。

镜像 config 身份从导出 Docker save 归档的唯一 manifest.json 所引用的配置原始字节计算 SHA256，并核对引用路径摘要；不使用 Docker inspect Id 代替。containerd 存储下该 Id 可能是 OCI index/manifest 身份。验证器来自触发时受保护工作流源码，独立于选定服务器源码，拒绝重复归档条目、重复 JSON 键、多镜像及配置引用摘要不匹配。服务器原有 Podman config ID、平台、revision 和 tar 摘要门禁保持不变。

状态：已实现，待审查及隔离 Linux 集成验收；不表示已部署。

GitHub 工作流和部署入口来自触发时受保护 main，选定 tag/commit 仅进入无部署密钥的构建 runner。受保护 server-production 环境仅向独立部署 job 提供专用 SSH 凭据，服务器运行 root 拥有的固定入口。

Docker/Podman 的镜像 config ID 接受裸小写 64 位或 sha256 前缀形式，解析后统一为裸小写 64 位。兼容审批键、镜像比较、Podman 参数和审计共享该身份；manifest digest 和 tar SHA256 分别是不同概念，不能互换。数据库兼容审批只允许精确旧 config ID/新 commit 的 rollback-safe 配对，未知及不兼容配对在切换前阻断。

切换前必须持久化旧镜像、unit 和已验证备份位置；持久化失败即停止。切换后的诊断写入不构成恢复前置条件，文件失败使用脱敏 AUTHPRIV 日志兜底，日志也失败时仍尝试已获批准的兼容恢复，并保留原始异常。不会自动覆盖数据库。

旧 root 0700 安装目录以专用附加组迁移为 root:poke-life-deploy 0710，只授予部署账号穿越权限。授予前清除额外 ACL 并封闭旧文件/目录，只有 staging 由部署账号持有 0700。准备器由管理员一次性执行，每次升级检查布局；sudo 范围始终限于固定升级 wrapper，不授予准备器或通用解释器。

操作步骤与未覆盖边界见 [升级文档](../../deploy/poke-life/UPGRADE.md) 和 [验证记录](../../deploy/poke-life/UPGRADE-VALIDATION.md)。
