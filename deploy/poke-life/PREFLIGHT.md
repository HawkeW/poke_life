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

独立 Actions **Server read-only preflight** 只允许 main，绑定受保护 server-production。Node 入口先用 GitHub API 核对审批/禁止自审/禁止管理员绕过/main 限制，以及环境下确实存在 SERVER_SSH_KEY，再使用工作流注入的密钥，防止环境缺失时静默采用仓库级 root 密钥。GitHub 默认 GITHUB_TOKEN 未必有环境 secrets 元数据读取权限，因此另需环境级 `SERVER_CONFIG_READ_TOKEN`：仅该仓库 Environments/Secrets 元数据只读权限的 fine-grained token，不能读取 secret 值；无权限时直接失败，不回退。该 token 不传给 SSH。账号必须 poke-deploy，主机公钥严格校验，无任何部署后续步骤。

本次不运行该 Actions，也不连接真实服务器。需管理员审查初始化计划、安装公钥、核对主机指纹和服务器前置条件，再自行审批只读运行。现有仓库级 secret 保持不动；环境部署私钥应为独立新密钥。

本地验证通过：`node --test scripts/server-preflight.test.mjs` 3 项、`python -B deploy/poke-life/test_initialization.py` 2 项、`python -B deploy/poke-life/test_preflight.py` 3 项、actionlint，以及 pnpm check 的77项测试。模拟预检覆盖成功/SSH失败、环境保护与环境级密钥缺失阻断、无上传/部署命令、传给 SSH 的环境无凭据、缺备份阻断、授权失败，以及临时 SQLite/在线文件字节不变且无新 WAL/shm。外部命令与网络是 mock；完整 SSH/systemd/授权只读集成及初始化幂等实机正反演练尚未执行，不能据此批准生产部署。初始化 plan 使用本机临时 sudoers 文件，不能称为全文件系统零写入；服务器 preflight 不创建该文件。
