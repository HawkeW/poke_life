# 复审修正验证记录

复审修正基线：18d51eb；其后用户授权推送并执行隔离验收。没有访问生产、执行真实管理端审计或更改现有环境/仓库密钥及保护。

## 授权后的 Linux 实测

隔离运行 [52758864010](https://github.com/HawkeW/poke_life/actions/runs/52758864010) 在 e073d6d 通过：真实 plan/apply/reapply、相同安装文件字节保持、源冲突拒绝、临时 sshd 严格回环主机校验、固定 sudo 预检成功、任意 sudo 命令拒绝、缺备份预检失败，并断言数据/备份/配置/staging 字节不变。仅使用 GitHub-hosted Ubuntu、随机账户/目录、临时 SSH/host key 和合成 SQLite/HTTP/WS。新增脚本还会用真实 ssh-keygen 导出新 fixture 私钥公钥，要求固定生产指纹门禁拒绝该错误身份；该追加断言的结果以随后运行日志为准，不读取生产私钥进行正例。

此前失败定位为测试适配器 backup_name 契约不匹配，以及初始化函数的 umask 077 导致 Docker COPY 后公开 fixture 源码不可由 UID10001 读取；修复仅调整测试命名和公开服务源码 0644，未放宽生产校验或断言。新增契约回归已通过。

已修正：移除 SERVER_CONFIG_READ_TOKEN 运行时依赖；审批前管理端审计只使用现有 gh 身份和只读 API，明确不自动证明注入 secret 的作用域。预检与升级共用固定 Ed25519 公钥 SHA256 指纹门禁，导出失败/空/错误算法/错误密钥在网络前停止。现有变量名和 SERVER_SSH_KEY 保持不变。后续按用户明确授权同步单人规则：唯一审核人 HawkeW、允许自审、禁止管理员绕过、仅 main，每次仍需手动审批；本任务没有改远端配置。

初始化防御补强：账户不存在与主组查询失败分开处理；拒绝孤立同名主组和额外主/附加组成员；即使安装目录尚不存在也校验 HOME/.ssh ACL；检查可信源及目的祖先 root 所有且不可由组/其他写入。

本轮实际通过：

- Node 8 项：管理员规则验证、模拟固定只读 SSH、精确公钥指纹成功与空/错误/旧密钥拒绝，共用升级/预检门禁；没有实际 SSH。
- Python 初始化 2 项、预检 3 项、升级回归22项；前两组的 root/系统命令/网络为 mock，SQLite 和本机临时文件读取、前后字节比对真实执行。
- actionlint：server-preflight.yml、server-upgrade.yml、server-initialization-acceptance.yml。
- 新增/修改 Python AST 语法检查。
- pnpm check：类型、lint、18 文件 / 77 项通过。

独立 Linux 初始化/SSH 验收工作流的真实执行证据见上节。复用已有合成 HTTP/WS 服务和路径适配器，仅测试外部路径映射，不改生产文件或使用生产部署密钥。fixture 密钥不冒充固定生产指纹；正例指纹使用公开公钥，错误身份使用新 fixture 密钥验证。

未验证：初始化每阶段中断后重跑、真实生产 sshd/PAM/sudo/ACL 配置、生产 TLS/nginx/授权和备份新鲜度、在线库内容及版本迁移、生产环境私钥的运行时正例。该预检使用同一可部署身份，客户端固定只读命令不代表服务器强制只读账号。读取/SSH/HTTP 可以产生 atime 或访问日志，不承诺系统零写入。不得据此批准生产部署。
