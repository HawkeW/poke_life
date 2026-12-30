# Poke Life 同步服务部署

## 当前入口

已有首次安装脚本另有独立 Node.js 入口 `pnpm deploy:server --dry-run`；仅在目标 Linux 主机显式使用 `--execute-local-initial-install` 才执行。客户端发布不会调用，详见[发布指南](../../docs/release.md)。

- 公网：`https://notes.oncew.com/poke-life`
- 健康检查：`https://notes.oncew.com/poke-life/health`，正常返回 `ok`。
- 客户端默认值：`apps/desktop/src/config.ts` 的 `defaultSyncServer`。Windows、macOS、Android 共用；新构建无需额外环境变量。
- 默认地址只预填服务入口。玩家仍需登录或通过邀请码注册；同一玩家的其他设备使用同账号或设备配对。已有绑定地址优先，不自动迁移或合并旧历史。

## 服务器布局

在 `8.155.13.240` 上以 Podman（该机器的 docker 命令实际指向 Podman）运行：

| 内容                | 位置                                                                                    |
| ------------------- | --------------------------------------------------------------------------------------- |
| systemd 服务 / 容器 | `poke-life-sync.service` / `poke-life-sync`                                             |
| 镜像                | `docker.io/library/poke-life-sync:0.4.3`                                                |
| HTTP 监听           | `127.0.0.1:3840`，不直接开放公网                                                        |
| 数据库              | `/var/lib/poke-life/sync.sqlite3`，目录所有者 UID 10001、权限 700                       |
| 部署文件与版本记录  | `/opt/poke-life/`，目录权限 700                                                         |
| nginx 入口          | 现有 `notes.oncew.com.conf` 中的 `/poke-life/`                                          |
| nginx 登录限流      | `00.poke-life-limits.conf`，login/register/pair 每 IP 6 次/分钟，允许短时突发，超限 429 |
| 每日备份            | `poke-life-backup.timer`，服务器时间 04:15 起随机延后最多 5 分钟                        |
| 备份位置            | `/var/backups/poke-life/`，SQLite 在线备份、完整性检查，保留最近 7 份成功快照           |

容器以 UID 10001 运行，只读根文件系统、去除 capabilities、禁止提权，内存上限 192 MiB、CPU 上限 1 核。nginx 终止 TLS，转发 Authorization 和 WebSocket 升级，去掉 `/poke-life/` 前缀，响应不缓存。HTTPS 证书沿用现有 notes 站点的维护方式。

管理员凭据单独保存在服务器 `/opt/poke-life/admin-credentials.txt`（600）和运营者本机忽略的 `.local-tools/poke-life-server-admin.txt`。凭据不进入客户端或 Git。给其他玩家发邀请码，不分享管理员账号。备份目前在同一台服务器，不具备异机灾备能力。

## 首次安装

1. 在构建机执行 `docker build -f Dockerfile.sync -t poke-life-sync:0.4.3 .`。基础镜像已按已验证的摘要固定，升级基础镜像时需重新验证。
2. 用 `docker save` 导出并 gzip 压缩；通过 SSH/SCP 传到服务器 `/opt/poke-life/staging/image.tar.gz`，传输后核对 SHA-256。
3. 把本目录文件传到同一 staging 目录。服务器需有 Podman、systemd、Python 3.11 和 nginx。
4. 执行 `bash /opt/poke-life/staging/deploy.sh`。脚本仅允许首次部署，已有容器或数据库时拒绝执行。脚本生成与该容器对应的 systemd unit。
5. 通过交互式命令创建首个管理员：`podman exec -it poke-life-sync life-server add-user oncew`。自动化可使用 `-i --env LIFE_PASSWORD_FILE=/dev/stdin`，从标准输入提供密码；不要把密码写进参数。
6. 执行 `python3 /opt/poke-life/staging/install_proxy.py`。它备份目标 vhost、安装独立限流定义、运行 nginx 配置检查，再平滑 reload；校验失败时还原配置。
7. 核对公网 health、登录及设备配对、WebSocket、重启后授权保留，并实际运行备份检查。

## 运维与升级

```sh
systemctl status poke-life-sync
podman logs --tail 50 poke-life-sync
podman stats --no-stream poke-life-sync
systemctl list-timers poke-life-backup.timer
systemctl start poke-life-backup.service
curl --fail https://notes.oncew.com/poke-life/health
```

升级前协调客户端版本并清空待上传队列，手动触发备份并确认成功；停止服务后保存当前数据库及旧镜像版本。导入经过验证的新镜像，再以相同 UID、资源限制、回环端口和数据目录重建容器。**重建后必须重新生成 `/etc/systemd/system/poke-life-sync.service`**，因为生成的 unit 含容器 ID 的 PIDFile；然后 `systemctl daemon-reload` 并启动、复验。不要对已有数据库重复运行首次部署脚本。

停止服务：`systemctl disable --now poke-life-sync.service poke-life-backup.timer`。数据库保留。撤销 nginx 入口时恢复安装脚本输出的 `notes.oncew.com.conf.bak.poke-life.*` 备份（若后续站点有新改动，仅移除专用 location），移走 `00.poke-life-limits.conf`，通过 `nginx -t` 后平滑 reload。

## 本次验证范围

基于服务端提交 `0c17b51` 构建镜像，在真实服务器和公网 HTTPS 上验证：健康检查、错误密码与无授权请求拒绝、两个独立设备授权、配对码单次使用、空喝水/任务流读取、WebSocket 升级与关闭、服务重启后账号及设备授权保留、退出后令牌失效、无邀请码注册拒绝、限流返回 429，且 health 不受影响。验证用的两个设备令牌已撤销；没有写入玩家喝水或任务记录。

在线备份已执行，最近快照 `PRAGMA integrity_check` 返回 `ok`，包含 1 个管理员账号。客户端 `pnpm check` 26 项通过，`pnpm web` 成功，产物包含默认地址。尚未构建本次修改后的桌面安装包/Android APK，也未将本轮公网验证称为 Android 真机验证。
