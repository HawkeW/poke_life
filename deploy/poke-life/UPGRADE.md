# 独立服务器手动升级

此流程不发布 Android，不使用 Android 密钥、管理员密码或首次安装 `deploy.sh`。仅支持已有 Linux x86_64、rootful Podman 和 systemd 服务。服务器不编译。当前 root 登录只能用于管理员参考与一次性安装，Actions 必须使用专用账号。

## 一次性准备（管理员人工执行）

先审查本目录 `upgrade.sh`、`upgrade.py`、`prepare-upgrade.py`。由管理员从可信副本安装到 `/opt/poke-life/`，owner 均 root:root；wrapper 为 0700，两个 Python 文件为 0600。`/opt`、`/opt/poke-life`、入口文件和所有父目录必须 root 拥有、非组/其他用户可写、不能是符号链接。安装 Python 3.11+、Podman（支持 generate systemd）、ACL 工具（setfacl/getfacl）、curl、systemd；确认现有备份服务与 timer 正常。

创建固定专用无密码登录账号 `poke-deploy`，禁止加入 wheel、sudo、docker 等管理组。另建仅有此账号的附加组 `poke-life-deploy`（不能作为其他账号主组），用于穿越父目录，不授予任何 sudo 或 Podman 权限：

```sh
groupadd --system poke-life-deploy
usermod -a -G poke-life-deploy poke-deploy
```

已有组先核对成员，不能盲目复用。首次安装文档的 `/opt/poke-life` 是 root:root 0700，仅把 staging 改 owner 无法上传；**不要改成 0755 或给账号目录读取权限**。管理员先将原 staging 的全部内容人工归档到另一个 root:root 0700 目录（包括隐藏文件，保留原数据，不直接清除）；确认空 staging，审查父目录所有直接条目均是 root 所有的普通文件或目录、没有符号链接。然后在可信 root 会话执行一次：

```sh
/usr/bin/python3.11 -I -B /opt/poke-life/prepare-upgrade.py --prepare
/usr/bin/python3.11 -I -B /opt/poke-life/prepare-upgrade.py --check
```

准备器先验证整个计划、非空旧 staging 则拒绝，在授予穿越前清除父目录及直接条目的额外/default ACL，并将旧文件和旧子目录的组/其他权限全部移除。最后把父目录设为 root:poke-life-deploy **0710**，仅 staging 设为 poke-deploy:poke-life-deploy **0700**；非 staging 的旧敏感条目保持 root-only，即使知道文件名也不能读取。其内部内容无需递归放宽权限。准备失败时父目录保持/收紧为 root-only，管理员排查后重试。每次升级入口也预检该布局；不会自己扩大权限。该准备器只准管理员执行，**不得加入 sudoers**；部署账号的 sudo 授权仍只有原固定升级 wrapper。

账号重新登录使附加组生效后，管理员必须预检（失败即停止配置 Actions）：

```sh
runuser -u poke-deploy -- test -x /opt/poke-life
runuser -u poke-deploy -- test ! -r /opt/poke-life
runuser -u poke-deploy -- test ! -w /opt/poke-life
runuser -u poke-deploy -- touch /opt/poke-life/staging/.upload-preflight
runuser -u poke-deploy -- rm /opt/poke-life/staging/.upload-preflight
runuser -u poke-deploy -- test ! -r /opt/poke-life/backup.py
runuser -u poke-deploy -- test ! -w /opt/poke-life/upgrade.sh
```

再核对 `getfacl -p /opt/poke-life` 不含额外用户/default ACL，`namei -l /opt/poke-life/staging` 的所有父目录可穿越但不可写，及已知旧敏感文件的直接读取确实失败。为账号配置仅 Actions 使用的 SSH 公钥，authorized_keys 使用 `restrict`（禁用转发、PTY 等），限制来源 IP 如条件允许。不要共享个人 root 密钥。staging 只存镜像包，任何脚本、配置、unit 都不能从 staging 执行或安装。

创建 root:root 0700 的 `/etc/poke-life-deploy` 和 `/var/lib/poke-life-deploy`。`acceptance-token` 为 root:root 0600 的单行现有设备 bearer token。另建独立、无业务数据的验收账号，配对一个非管理员设备作为验收凭据；当前协议没有专用只读 token scope，非管理员设备仍可能同步自己账号的数据，这是现有权限模型的边界。脚本仅发出授权 GET WebSocket 请求，等待 `ready`，不创建账号、不登录、不发送同步请求。凭据缺失、格式无效或过期在更改容器前阻断。不得把 token 放入 GitHub、命令行、日志或仓库。

`compatibility.json` 为 root:root 0600 的 JSON，初始 `{}`。管理员对旧镜像 ID 与目标完整 commit 的**精确配对**审查服务器 schema、协议及客户端兼容性，并用数据库快照在隔离环境演练新版本迁移及旧镜像重新打开迁移后数据库。确认无损后加入：

```json
{"<旧镜像裸64位config ID>/<目标40位SHA>": "rollback-safe"}
```

这里的占位符必须替换为真实身份。所有身份统一为**裸小写 64 位 config ID**：Docker `.Id` 的 `sha256:` 前缀与 Podman 裸 `.Image`/JSON `Id` 都经严格解析后去前缀；兼容键、旧/新镜像比较、保留标签、create 和审计全部使用裸 ID。绝不使用 `Digest`、`RepoDigests` 或 registry manifest digest 代替 config ID。已有带前缀审批键须由管理员核对后改为规范裸 ID；不能自动扩大审批。未知、显式 incompatible、需要数据回退的版本一律阻断，既不切换也不盲回滚。不得为了通过流程盲填批准。需要不可逆迁移时必须另行安排维护窗口、停客户端写入、离线恢复演练和人工数据迁移，不通过这个自动升级入口执行。备份不是自动覆盖数据库的许可。

使用 `visudo -f /etc/sudoers.d/poke-life-upgrade` 安装（兼容 sudo 1.9.5p2，显式空参数，无正则或通配授权）唯一授权：

```sudoers
Defaults:poke-deploy env_reset
poke-deploy ALL=(root) NOPASSWD: /opt/poke-life/upgrade.sh "", /opt/poke-life/preflight.sh ""
```

用 `visudo -cf /etc/sudoers.d/poke-life-upgrade` 验证，再用 `sudo -l -U poke-deploy` 核对。禁止 `sudo bash`、`sudo python`、`sudo podman`、通配命令、SETENV 或允许账号修改 root 入口。脚本内部也独立校验参数。账号可请求运行选定镜像，这是部署权限，必须只授予受保护部署环境。

## GitHub 配置与运行

将工作流经审查合入受保护 `main`。`server-production` environment 按用户明确选择配置：唯一审核人 HawkeW、prevent_self_review=false（允许自审）、can_admins_bypass=false，仅允许 main；每次仍需手动审核，不是自动批准或双人职责分离。禁止其他工作流或分支获得这个环境的部署密钥。配置该 environment 的 Variables：

| 名称 | 值 |
| --- | --- |
| SERVER_HOST | `8.155.13.240` |
| SERVER_PORT | `22` |
| SERVER_USER | 固定专用账号 `poke-deploy`，与服务器预检一致 |
| SERVER_KNOWN_HOSTS | 带外核实的完整 OpenSSH known_hosts 公钥记录，默认端口使用主机名/IP，非默认端口使用 `[host]:port` |

Secret `SERVER_SSH_KEY` 单独配置为该账号专用私钥。缺失配置直接失败，严格主机校验，绝不 `ssh-keyscan` 自动信任或禁用检查。主机轮换必须先带外核验再更新记录。

在 Actions 选择 **Server upgrade** → Run workflow，工作流分支选 **main**，target 填 `refs/tags/vX.Y.Z` 或 40 位小写 commit SHA。标签在可信 job 中一次性剥离到不可变 commit，后续只用完整 SHA。workflow 与部署代码固定为触发时 main 的 `github.sha`，所选源码仅进入独立无密钥 build runner。检查 Rust 格式、life-server clippy 与测试后，使用根 `Dockerfile.sync` 构建 linux/amd64，镜像标签为 SHA。产物 JSON 使用明确的 `config_id` 字段（裸 64 位）及独立 `sha256` tar 校验字段，不再使用含糊的 `digest` 字段；本地构建没有 registry RepoDigest。服务器分别复核旧镜像实际 ID、新镜像 config ID、平台和 revision。环境审批时核对 workflow 来源、目标 SHA、构建摘要与兼容性审查。

同一环境 GitHub concurrency 不取消进行中作业；GitHub 可能替换尚未开始的 pending run，管理员需确认所需版本是否仍排队。服务器另以 root-only flock 防止独立请求并发。上传 `/opt/poke-life/staging/<SHA>.tar`，root 以 O_NOFOLLOW 打开后复制到私有目录并重新计算校验和，避免可写 staging 竞态。不要同时上传相同 SHA；校验失败会阻断。staging 镜像留待管理员按审计清理，不自动 prune 旧镜像。

## 切换、验收与恢复

先协调客户端升级顺序，让各设备同步成功并排空待上传队列，再暂停写入并备份后切换；绝不直接删除队列。流程保留 `/var/lib/poke-life/sync.sqlite3`、账号与设备授权，不初始化管理员、不清数据。记录旧镜像 ID/版本并保留 rollback 标签；运行 `poke-life-backup.service`，要求成功结果、唯一新快照、SQLite 完整性和账号/设备表可读，记录 `/var/backups/poke-life` 下实际文件路径。

重建容器固定为 127.0.0.1:3840、`/var/lib/poke-life:/data:Z`、10001:10001、192MiB、1 CPU、128 PIDs、只读根、cap-drop=all、no-new-privileges。每次重建（含恢复旧镜像）重新生成带新 PIDFile 的 systemd unit，原子替换并 daemon-reload、启动。检查 systemd active、容器 running、本机与 `https://notes.oncew.com/poke-life/health` 都是 HTTP 200 且正文精确 `ok`，然后验证 TLS WebSocket `/poke-life/v1/updates` 授权升级与 `ready`。不会更改 nginx、TLS、限流、备份 timer 或应用默认地址。

重建或验收失败仅在已批准 rollback-safe 前提下，用旧镜像重建并重新生成正确 unit、验收，保留原数据库，不恢复备份覆盖数据。原 unit 内容保存在 root-only 审计中供诊断，不能直接复制旧 PIDFile unit 给新容器。恢复失败需人工处理，检查 `/var/lib/poke-life-deploy/*.json`（SHA、摘要、旧镜像、备份、结果）及 systemd 状态，不把包含敏感数据的日志粘贴到 Actions。断电、SIGKILL、SSH 中断可能留下需人工核对的状态；先取远端锁、确认容器和审计，再恢复，不能盲重跑或覆盖数据。

切换前必须把旧镜像、版本、原 unit 和备份位置以临时文件 + fsync + 原子替换 + 目录 fsync 持久化；ENOSPC、EIO、只读等任何必要审计故障均在 stop/rm 前安全停止。切换后的结果/错误审计为尽力写入，不能阻断已批准兼容回滚；原始切换/验收异常始终保留，恢复错误另记。审计含阶段、错误类型与 errno，不记录异常消息、命令输出或凭据。文件写入失败时使用 AUTHPRIV 的 root/admin 受限系统日志兜底（`journalctl -t poke-life-upgrade`）；即使日志端也不可用仍尝试恢复，仅输出固定脱敏提示。管理员应确认 journal/传统 authpriv 日志读取范围只包含可信管理员；不能把详细应用日志导出到 Actions。

## 本地验证范围

```sh
node --test scripts/server-upgrade.test.mjs
python deploy/poke-life/test_upgrade.py
python deploy/poke-life/test_linux_acceptance.py
actionlint .github/workflows/server-upgrade.yml
actionlint .github/workflows/server-upgrade-acceptance.yml
sh -n deploy/poke-life/upgrade.sh
pnpm check
```

Python 测试用临时目录、真实 SQLite 验证与 mock 命令，不连接生产；覆盖成功、校验/镜像身份失败、备份失败、兼容性未知阻断、重建失败、健康/授权验收异常、兼容恢复及恢复失败，并验证两次重建分别生成 unit。Windows 下 O_NOFOLLOW/flock 是 Linux 集成边界，测试不声称覆盖其内核行为；真实 Podman/systemd、SSH 权限、TLS WebSocket 和旧数据迁移必须在隔离 Linux 主机演练后才准许配置生产审批。

**Isolated server upgrade acceptance** 手动工作流只运行在一次性的 GitHub-hosted Ubuntu runner，不绑定 production environment，不读取任何生产 secrets。入口 `linux_acceptance.py --isolated-runner` 与子进程 launcher 均检查 root、GITHUB_ACTIONS 与 github-hosted 标记；**不要在现有服务器执行或伪造标记**。2026-12-30 已在 `2650ccd` [实际运行并通过](https://github.com/HawkeW/poke_life/actions/runs/52715116624)，包括下述成功和自动回滚断言；完整证据及未覆盖项见 [验证记录](UPGRADE-VALIDATION.md)。隔离通过不等于批准生产部署。

测试先用真实 Docker 构建 old/new/bad 三个合成 Python 镜像并 save，只有 old 预先 Podman load；new/bad 必须由升级入口实际验证 tar、复制到 root 私有目录并 load。种子旧容器在切换前就检查 HTTP 200/ok、config ID/版本、systemd active、当前 conmon PIDFile/MainPID，以及 192MiB/1 CPU/128 PIDs、只读根、UID/GID 10001、capability bounding/effective 均为零、no-new-privileges、回环端口、环境和数据挂载。后续成功与恢复状态重复这些检查，PIDFile 必须变化。

临时非管理员账号实际上传 staging，经唯一带参数正则的临时 sudo wrapper 调用**逐字复制未修改的 `upgrade.py` 的 `main`**；拒绝 sudo 任意命令和缺参 wrapper。测试 launcher 只把固定路径/账号/服务名映射到随机沙箱，把备份 unit 名映射到临时 oneshot 服务，把两条 health URL 和 WebSocket 映射到回环 fixture。未替换 main/upgrade/perform_upgrade、备份校验、审批门禁、flock、staging 复制与 SHA256、Podman 导入/身份、原子审计、recreate 或自动回滚逻辑。旧 root 0700 布局、ACL 收紧、普通账号穿越和敏感文件拒读仍用实际 Linux 权限验证。

合成 SQLite 含一个非管理员 accounts 记录和一个 devices 授权摘要；健康接口实际只读查表，回环 WebSocket 根据该摘要授权并发送 ready，同时检查错误 token 被拒绝。临时 root oneshot 备份服务使用 SQLite backup API，真正由 upgrade.backup 启动、检查成功和新文件完整性。精确 old-ID/new-SHA 审批只写沙箱 root-only JSON。第一轮 old → new 必须成功；第二轮 new → bad 在 HTTP 503 验收失败后必须由入口自动恢复 new，命令仍返回失败。两轮都核对审计 SHA/config ID/tar hash、旧镜像和旧版本、原 unit、实际新备份、success/rolled-back 及失败阶段，并比对当前数据库和备份中的全部合成账号/授权记录。不会用主动 recreate 冒充自动回滚。

测试只创建随机命名账号/组、`/var/lib/poke-life-acceptance-*`、临时 sudoers、独立服务和测试镜像，finally 清理；不使用生产 wrapper 路径，不连接任何生产地址，也不配置 SSH 或真实凭据。外部依赖的边界：回环 fixture 不代表生产 TLS、nginx 路径/限流或真实 life-server 授权协议全链路；临时 sudo 规则不证明生产安装和 SSH 主机公钥配置正确；合成数据库不证明 0.4.3 到目标版本迁移兼容；Ubuntu runner 不证明生产 SELinux 的 :Z relabel/enforcement。审计 ENOSPC/EIO/只读仍为定向单元故障注入，未在 runner 系统盘制造故障。上述生产前门禁保持不变。
