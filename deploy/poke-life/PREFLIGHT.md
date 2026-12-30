# 初始化和只读预检

本功能尚未连接生产、未在真实服务器执行；本地与模拟测试不代表生产前置条件已通过。

管理员将经过审查的本目录脚本复制到 root 拥有、不可由其他用户写入的源目录，并显式提供部署公钥文件：

```sh
python3 -I -B initialize-upgrade.py --public-key /root/poke-life-deploy.pub
python3 -I -B initialize-upgrade.py --public-key /root/poke-life-deploy.pub --apply
```

第一条仅验证计划（sudoers 校验使用本机私有临时文件）；第二条才创建固定账号/组、root 拥有的固定入口、restrict authorized_keys 和唯一精确 sudoers。相同安装可重复执行；已有不同代码、密钥、账号属性、额外组或权限冲突即停，不覆盖既有内容。失败可能留下已创建的同配置条目，管理员检查后重试。旧 staging 非空时先由管理员安全归档，不能删除数据。脚本不创建管理员、不操作数据库、服务、nginx 或 TLS。保留其他 SSH 密钥；该专用账号已有不同 authorized_keys 时须人工审查，不自动追加或删除。

专用账号 HOME 与 .ssh 为 root 拥有的 0755，authorized_keys 为 root 拥有的 0644（仅公钥），使 sshd 按目标 UID 读公钥但账号不能改写公钥或移除 restrict。不会复制私钥到服务器。既有同名账号必须已锁定口令且主组独占，已有额外 ACL/组权限会阻断，不自动清除。

服务器还须按 UPGRADE.md 安装并验证既有服务、备份、root-only acceptance-token 和精确版本 compatibility.json；初始化器不会生成业务授权或批准迁移。

只读入口为 `/opt/poke-life/preflight.sh`，Python 始终使用 `-I -B`。它只读取布局、sudoers、现有服务/容器、数据库文件元信息及已有备份，并验证本机/公网 HTTP 健康和只读授权 WebSocket。不会上传、启动备份、重建容器、加载镜像或写数据库；为避免活跃 WAL 只读连接创建 shm，不打开在线库，已有备份以 immutable 只读模式校验。通过不证明在线数据库最新内容、备份新鲜度或迁移兼容性。

独立 Actions **Server read-only preflight** 只允许 main，绑定受保护 server-production，不再需要 SERVER_CONFIG_READ_TOKEN。审批前管理员在自己的可信终端用现有 gh 身份执行 `node scripts/server-config-audit.mjs`，只读核对唯一审核人 HawkeW、允许自审、禁止管理员绕过、main 限制，以及环境 SERVER_SSH_KEY 的元数据存在性，不读取 secret 值，不修改配置。该审计不是运行时 secret 表达式的作用域证明：审批人仍须核对变量/密钥配置来源，不能把 PASS 宣传为自动证明作用域。

预检与升级都在任何 SSH/SCP 前，通过 `ssh-keygen -y -P ''` 在 runner 本地导出注入私钥的公钥，严格比对固定指纹 `SHA256:qiK+2WniQrtLrqX8GZbUuSByY22NmkETLm43ggYCGIs`。空、损坏、加密不可解锁、其他算法或指纹不符立即失败并删除本地临时文件；不输出公钥或私钥。变量名和环境 SERVER_SSH_KEY 保持不变；即使环境值缺失导致表达式取到仓库旧 root 密钥，也不能通过此指纹门禁。指纹证明密钥身份，不证明 GitHub secret 存放作用域。现有环境私钥不读取回、不替换。

用户已明确选择单人审批规则：唯一 required reviewer 为 HawkeW，prevent_self_review=false，can_admins_bypass=false，仅 main。每次仍须 HawkeW 手动审核，允许审核自己发起的运行；这不是双人职责分离，也不是自动批准或管理员绕过。本地审计精确核对该选择；本任务不更改远端保护、不添加自动触发。当前预检继续使用可部署身份，固定脚本只读，但持有该密钥者仍有 staging/upgrade 权限；restrict 不等于 forced-command 只读账号，不能声称服务器已强制只读身份隔离。

轮换必须另行授权：创建新的专用密钥、由独立管理员核对公钥指纹和服务器授权，再经审查更新上述代码固定指纹及环境密钥，部署与预检门禁同步更新。绝不临时禁用指纹校验、改为任意环境变量指纹或尝试旧 root 密钥；本任务未执行任何轮换。

本次不运行该 Actions，也不连接真实服务器。需管理员审查初始化计划、安装公钥、核对主机指纹和服务器前置条件，再由 HawkeW 按用户选择的单人规则手动审批只读运行。现有仓库级 secret 和环境部署密钥均保持不动。SSH 认证、HTTP 访问日志和文件 atime 可能变化；只读指不主动写业务数据/配置或启动操作，不承诺全系统零日志副作用。

独立 **Isolated initialization and read-only SSH acceptance** 仅手动、GitHub-hosted Ubuntu、无环境/生产凭据。脚本复用既有合成 HTTP/WS 服务和路径适配器，在随机 root 私有沙箱使用新生成的 fixture SSH/host key，执行 plan/apply/reapply、源冲突拒绝、真实 loopback sshd 严格 host key、sudo 任意命令拒绝、真实 readonly preflight 成功与缺备份失败，并核对数据/备份/配置/staging 字节不变。临时 systemd/Podman 和定时器只有合成服务，finally 清理。上述路径已在 e073d6d [实际通过](https://github.com/HawkeW/poke_life/actions/runs/52758864010)，完整崩溃/每阶段故障后重跑仍未覆盖，其他证据见 PREFLIGHT-REVIEW-VALIDATION.md。

本地验证通过：`node --test scripts/server-preflight.test.mjs` 3 项、`python -B deploy/poke-life/test_initialization.py` 2 项、`python -B deploy/poke-life/test_preflight.py` 3 项、actionlint，以及 pnpm check 的77项测试。模拟预检覆盖成功/SSH失败、环境保护与环境级密钥缺失阻断、无上传/部署命令、传给 SSH 的环境无凭据、缺备份阻断、授权失败，以及临时 SQLite/在线文件字节不变且无新 WAL/shm。外部命令与网络是 mock；完整 SSH/systemd/授权只读集成及初始化幂等实机正反演练尚未执行，不能据此批准生产部署。初始化 plan 使用本机临时 sudoers 文件，不能称为全文件系统零写入；服务器 preflight 不创建该文件。
