# 本地验证记录

2026-12-30：用户授权后已正常快进推送 main，并完成无生产凭据的 GitHub-hosted Linux 隔离验收。实测代码提交为 `2650ccdce8e28bd402c4996da455d569c74bbe52`；本报告后续更新仅改文档。未连接生产、未改真实数据/密钥/保护配置、未运行生产部署或客户端发布、未创建标签或 Release。

## 上轮 P1 红绿回归（基线 066f325，保留历史证据）

将同一测试套件定向绑定 `git show 066f325:deploy/poke-life/upgrade.py` 的内存模块，不修改基线或工作区文件，实际观察到：

- Docker 带前缀输入 + Podman 裸 Id 的黑盒测试在基线报 `loaded image identity mismatch`，修复后通过。
- 在公共文件 API 注入 ENOSPC(28)、EIO(5)、EROFS(30)，基线的回滚审计写入掩盖原始 RuntimeError；修复后保留同一个原始异常对象并执行新/旧镜像各一次 recreate。
- root 0700 旧布局回归在基线缺少准备/预检 API 而失败；修复后通过 POSIX 元数据模拟，验证先封闭旧条目、最后授予 0710 穿越，并拒绝非空 staging 和仍可读的旧文件。当时尚未运行 Linux；现已补充下方真实 Linux 证据，Windows 模拟不算内核证据。

## 上轮实际通过（8684d00，非本轮重跑声明）

- `python -B deploy/poke-life/test_upgrade.py`：22 项测试。含旧有成功/备份/健康/WS/重建测试，新增 config ID 双格式与严格拒绝、不同 manifest Digest 不得代替 Id、非法旧 ID 阻断、ENOSPC/EIO/只读在两个必要审计检查点阻止切换、切换后审计/日志失败仍恢复、恢复失败保留原始异常，以及显式 incompatible + 审计失败也不切换/不盲回滚。
- `node --test scripts/server-upgrade.test.mjs`：3 项测试，含 config ID 双格式严格规范化。
- actionlint 1.7.7：`server-upgrade.yml` 和 `server-upgrade-acceptance.yml`。
- Git Bash `bash -n deploy/poke-life/upgrade.sh`；所有新增/修改 Python 文件 AST 语法检查。
- `pnpm check`：类型、lint、18 个测试文件 / 77 项测试通过。
- 使用 `D:/oncew/poke_life/.local-tools/cargo` 与 `rustup`（仅进程环境）：`cargo fmt --all --manifest-path apps/desktop/src-tauri/Cargo.toml --check`、`cargo clippy --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-server --all-targets -- -D warnings`、`cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-server`（24 项测试）通过。本轮无 Rust 源码修改，未额外编译桌面端完整 workspace。

Python 的 Podman/容器检查 fixture 为按其裸 ID 输出形状构造的模拟数据，不是本机真实 Podman 抓取；所有外部系统命令均 mock。SQLite 完整性验证使用真实临时数据库。Windows 下 O_NOFOLLOW/flock 不测试内核行为，权限准备测试使用模拟 POSIX owner/mode/ACL 命令。

## 本地验收扩展阶段（92e0898）的检查边界

- `python -B deploy/poke-life/test_linux_acceptance.py`：4 项可移植测试，验证沙箱配置拒绝生产路径、只映射 health/WS/备份服务边界并保留 main/upgrade、资源与旧 PIDFile 断言能发现偏差、真实临时 SQLite 下 success/rolled-back 审计和账号/设备数据保留断言能发现删除。Podman/systemd 和内核资源输出在此单元测试中为 mock，不能当作 Linux 集成结果。
- `python -B deploy/poke-life/test_upgrade.py`：22 项既有回归重跑通过。
- actionlint 1.7.7 验收工作流检查及 Python AST 语法检查通过；fixture 内嵌 server/backup 源码也单独做语法检查。
- `pnpm check` 重跑：类型、lint、18 个文件 / 77 项测试通过。
- 该阶段未改变生产升级脚本、Rust 或前端代码，仅完成本地检查；后续用户授权的云端实测见下方。

## 已通过的完整入口 Linux 隔离验收

成功运行：[Linux 隔离验收 52715116624](https://github.com/HawkeW/poke_life/actions/runs/52715116624)，代码 `2650ccd`，UTC 08:49–08:52。独立 GitHub-hosted Ubuntu runner、Podman 4.9.3、真实 systemd；无 production environment、变量或凭据，应用网络仅回环合成 fixture。云端 Node 3 项、升级回归 22 项、验收脚本单元测试 5 项也通过。

同一代码的自动 [Checks 52715116800](https://github.com/HawkeW/poke_life/actions/runs/52715116800) 已成功，包含 demo/release 单元测试、pnpm check、格式、web 构建以及 Rust workspace fmt/clippy/test；没有客户端发布步骤。

首次 [52714391531](https://github.com/HawkeW/poke_life/actions/runs/52714391531) 被 runner `/opt` 祖先权限预检阻断，改用逐级预检的 `/var/lib` 私有沙箱（`8d08b59`），未放宽生产权限断言。第二次 [52714717987](https://github.com/HawkeW/poke_life/actions/runs/52714717987) 在旧容器真实预检后失败；测试 launcher 导入模块会产生违反 root-only 布局要求的字节码目录，`2650ccd` 在测试入口与 wrapper 禁止字节码，并补隔离子进程回归与脱敏阶段诊断。第三次全部通过，生产入口/兼容审批/权限检查未修改。

成功日志实际输出权限、锁、初始旧状态、`full main: success`、`full main: rolled-back` 五项 PASS；以下断言使用真实 Linux 系统调用、命令与文件，而非 mock：

- root 0700 上传拒绝 → 准备后仅穿越/写 staging；旧 ACL/敏感文件拒读；实际 flock/O_NOFOLLOW。
- old/new/bad 三个随机 revision 的 Docker build/save；只预装 old，new/bad 由未修改的 upgrade.main 实际校验 staging SHA256、root 私有复制和 Podman load，严格比对 config ID/平台/revision。
- 初始旧容器在任何切换前核对 health 200/ok、镜像版本、systemd、当前 conmon PIDFile/MainPID，以及 memory/CPU/PIDs/UID/GID/read-only/caps/no-new-privileges/回环绑定/挂载；成功和恢复后重复核对，PIDFile 必须变化。
- 临时非管理员账号 → 唯一正则参数 sudo wrapper → 未修改的 main；临时 sudo 规则拒绝任意命令和缺参入口，不授予通用解释器。
- 使用 SQLite 合成 accounts/devices（含授权摘要）及 root-only 兼容审批；临时 root oneshot SQLite backup 服务由实际 upgrade.backup 启动并检验成功、新快照、integrity 和表可读。
- old → new 真正成功；new → HTTP 503 bad 经实际 wait_verify 失败触发自动恢复 new，入口返回失败，验证 rolled-back/verify-new/verify-old 审计，不主动调用 recreate 伪造恢复。
- 每轮核对 SHA/config ID/tar hash、旧镜像/版本/旧 unit、实际新备份、保留旧镜像，并逐行比对当前库及备份的合成账号和设备授权记录。

测试适配器仅替换固定沙箱常量、备份 unit 名和外部网络边界：健康 URL 映射同一个 loopback health，WebSocket 使用 loopback 合成授权 fixture（真实 101/ready/错误 token 拒绝，但无 TLS）。不替换 main、upgrade、审批、归档校验、备份校验、审计、recreate 或自动恢复代码。只创建随机账号/组、`/var/lib/poke-life-acceptance-*`、临时 sudoers、独立 unit/镜像及合成 SQLite，在 finally 清理；不能在现有服务器执行。

仍未覆盖且不安全伪装为通过：生产固定 wrapper 安装/SSH/主机公钥、实际公网 TLS/nginx 路径/限流、真实 life-server 授权协议和跨版本数据库迁移、断电/SIGKILL/SSH 中断恢复。临时 sudo 测试不证明生产规则已安装；合成 SQLite 不证明 0.4.3 升级兼容；Ubuntu runner 不证明生产 SELinux 的 :Z relabel/enforcement。ENOSPC/EIO/只读仅保留单元故障注入，未在 runner 系统盘制造故障。每个精确旧 config ID/新 SHA 的迁移与旧镜像重新打开证据仍是独立生产审批门禁，默认不批准。
