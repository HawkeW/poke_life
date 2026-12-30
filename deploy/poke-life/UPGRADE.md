# 独立服务器手动升级

此流程不发布 Android，不使用 Android 密钥、管理员密码或首次安装 `deploy.sh`。仅支持已有 Linux x86_64、rootful Podman 和 systemd 服务。服务器不编译。当前 root 登录只能用于管理员参考与一次性安装，Actions 必须使用专用账号。

## 一次性准备（管理员人工执行）

先审查本目录 `upgrade.sh`、`upgrade.py`，在服务器用可信副本安装为 `/opt/poke-life/upgrade.sh`（root:root 0755）和 `/opt/poke-life/upgrade.py`（root:root 0644）。`/opt`、`/opt/poke-life`、入口文件和所有父目录必须 root 拥有、非组/其他用户可写、不能是符号链接。安装 Python 3.11+、Podman（支持 generate systemd）、curl、systemd；确认现有备份服务与 timer 正常。

创建专用无密码登录账号 `poke-deploy`，禁止加入 wheel、sudo、docker 等管理组。仅 `/opt/poke-life/staging` 归该账号所有，0700；父目录不可写。为此账号配置仅 Actions 使用的 SSH 公钥，authorized_keys 使用 `restrict`（禁用转发、PTY 等），限制来源 IP 如条件允许。不要共享个人 root 密钥。staging 只存镜像包，任何脚本、配置、unit 都不能从 staging 执行或安装。

创建 root:root 0700 的 `/etc/poke-life-deploy` 和 `/var/lib/poke-life-deploy`。`acceptance-token` 为 root:root 0600 的单行现有设备 bearer token。另建独立、无业务数据的验收账号，配对一个非管理员设备作为验收凭据；当前协议没有专用只读 token scope，非管理员设备仍可能同步自己账号的数据，这是现有权限模型的边界。脚本仅发出授权 GET WebSocket 请求，等待 `ready`，不创建账号、不登录、不发送同步请求。凭据缺失、格式无效或过期在更改容器前阻断。不得把 token 放入 GitHub、命令行、日志或仓库。

`compatibility.json` 为 root:root 0600 的 JSON，初始 `{}`。管理员对旧镜像 ID 与目标完整 commit 的**精确配对**审查服务器 schema、协议及客户端兼容性，并用数据库快照在隔离环境演练新版本迁移及旧镜像重新打开迁移后数据库。确认无损后加入：

```json
{"sha256:<旧镜像64位ID>/<目标40位SHA>": "rollback-safe"}
```

这里的占位符必须替换为真实身份；未知、不兼容、需要数据回退的版本一律保持未批准，流程阻断。不得为了通过流程盲填批准。需要不可逆迁移时必须另行安排维护窗口、停客户端写入、离线恢复演练和人工数据迁移，不通过这个自动升级入口执行。备份不是自动覆盖数据库的许可。

使用 `visudo -f /etc/sudoers.d/poke-life-upgrade` 安装（sudo 1.9.10+，支持参数正则）唯一授权：

```sudoers
Defaults:poke-deploy env_reset
poke-deploy ALL=(root) NOPASSWD: /opt/poke-life/upgrade.sh ^[0-9a-f]{40} [0-9a-f]{64} sha256\:[0-9a-f]{64}$
```

用 `visudo -cf /etc/sudoers.d/poke-life-upgrade` 验证，再用 `sudo -l -U poke-deploy` 核对。禁止 `sudo bash`、`sudo python`、`sudo podman`、通配命令、SETENV 或允许账号修改 root 入口。脚本内部也独立校验参数。账号可请求运行选定镜像，这是部署权限，必须只授予受保护部署环境。

## GitHub 配置与运行

将工作流经审查合入受保护 `main`。创建 `server-production` environment，要求独立审批人、禁止自行审批、只允许受保护 main 分支；禁止其他工作流或分支获得这个环境的部署密钥。配置该 environment 的 Variables：

| 名称 | 值 |
| --- | --- |
| SERVER_HOST | `8.155.13.240` |
| SERVER_PORT | `22` |
| SERVER_USER | 专用账号，例如 `poke-deploy` |
| SERVER_KNOWN_HOSTS | 带外核实的完整 OpenSSH known_hosts 公钥记录，默认端口使用主机名/IP，非默认端口使用 `[host]:port` |

Secret `SERVER_SSH_KEY` 单独配置为该账号专用私钥。缺失配置直接失败，严格主机校验，绝不 `ssh-keyscan` 自动信任或禁用检查。主机轮换必须先带外核验再更新记录。

在 Actions 选择 **Server upgrade** → Run workflow，工作流分支选 **main**，target 填 `refs/tags/vX.Y.Z` 或 40 位小写 commit SHA。标签在可信 job 中一次性剥离到不可变 commit，后续只用完整 SHA。workflow 与部署代码固定为触发时 main 的 `github.sha`，所选源码仅进入独立无密钥 build runner。检查 Rust 格式、life-server clippy 与测试后，使用根 `Dockerfile.sync` 构建 linux/amd64，镜像标签为 SHA。产物记录 tar SHA256 和 image config digest（本地构建未推 registry，故没有 registry RepoDigest）；服务器复核 ID、平台和 revision。环境审批时核对 workflow 来源、目标 SHA、构建摘要与兼容性审查。

同一环境 GitHub concurrency 不取消进行中作业；GitHub 可能替换尚未开始的 pending run，管理员需确认所需版本是否仍排队。服务器另以 root-only flock 防止独立请求并发。上传 `/opt/poke-life/staging/<SHA>.tar`，root 以 O_NOFOLLOW 打开后复制到私有目录并重新计算校验和，避免可写 staging 竞态。不要同时上传相同 SHA；校验失败会阻断。staging 镜像留待管理员按审计清理，不自动 prune 旧镜像。

## 切换、验收与恢复

先协调客户端升级顺序，让各设备同步成功并排空待上传队列，再暂停写入并备份后切换；绝不直接删除队列。流程保留 `/var/lib/poke-life/sync.sqlite3`、账号与设备授权，不初始化管理员、不清数据。记录旧镜像 ID/版本并保留 rollback 标签；运行 `poke-life-backup.service`，要求成功结果、唯一新快照、SQLite 完整性和账号/设备表可读，记录 `/var/backups/poke-life` 下实际文件路径。

重建容器固定为 127.0.0.1:3840、`/var/lib/poke-life:/data:Z`、10001:10001、192MiB、1 CPU、128 PIDs、只读根、cap-drop=all、no-new-privileges。每次重建（含恢复旧镜像）重新生成带新 PIDFile 的 systemd unit，原子替换并 daemon-reload、启动。检查 systemd active、容器 running、本机与 `https://notes.oncew.com/poke-life/health` 都是 HTTP 200 且正文精确 `ok`，然后验证 TLS WebSocket `/poke-life/v1/updates` 授权升级与 `ready`。不会更改 nginx、TLS、限流、备份 timer 或应用默认地址。

重建或验收失败仅在已批准 rollback-safe 前提下，用旧镜像重建并重新生成正确 unit、验收，保留原数据库，不恢复备份覆盖数据。原 unit 内容保存在 root-only 审计中供诊断，不能直接复制旧 PIDFile unit 给新容器。恢复失败需人工处理，检查 `/var/lib/poke-life-deploy/*.json`（SHA、摘要、旧镜像、备份、结果）及 systemd 状态，不把包含敏感数据的日志粘贴到 Actions。断电、SIGKILL、SSH 中断可能留下需人工核对的状态；先取远端锁、确认容器和审计，再恢复，不能盲重跑或覆盖数据。

## 本地验证范围

```sh
node --test scripts/server-upgrade.test.mjs
python deploy/poke-life/test_upgrade.py
actionlint .github/workflows/server-upgrade.yml
sh -n deploy/poke-life/upgrade.sh
pnpm check
```

Python 测试用临时目录、真实 SQLite 验证与 mock 命令，不连接生产；覆盖成功、校验/镜像身份失败、备份失败、兼容性未知阻断、重建失败、健康/授权验收异常、兼容恢复及恢复失败，并验证两次重建分别生成 unit。Windows 下 O_NOFOLLOW/flock 是 Linux 集成边界，测试不声称覆盖其内核行为；真实 Podman/systemd、SSH 权限、TLS WebSocket 和旧数据迁移必须在隔离 Linux 主机演练后才准许配置生产审批。
