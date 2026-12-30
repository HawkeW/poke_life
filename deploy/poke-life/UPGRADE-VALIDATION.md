# 本地验证记录

当前验收扩展基线：`8684d001b0b08cb63a35a8daa43737ae4dd2ff1e`，依据指定 review8684/REVIEW.txt 末尾覆盖缺口，仅修改验收工作流、脚本和文档，生产升级实现与门禁未修改。未连接生产、未推送、未改真实系统配置或密钥、未触发真实部署/Actions。

## 上轮 P1 红绿回归（基线 066f325，保留历史证据）

将同一测试套件定向绑定 `git show 066f325:deploy/poke-life/upgrade.py` 的内存模块，不修改基线或工作区文件，实际观察到：

- Docker 带前缀输入 + Podman 裸 Id 的黑盒测试在基线报 `loaded image identity mismatch`，修复后通过。
- 在公共文件 API 注入 ENOSPC(28)、EIO(5)、EROFS(30)，基线的回滚审计写入掩盖原始 RuntimeError；修复后保留同一个原始异常对象并执行新/旧镜像各一次 recreate。
- root 0700 旧布局回归在基线缺少准备/预检 API 而失败；修复后通过 POSIX 元数据模拟，验证先封闭旧条目、最后授予 0710 穿越，并拒绝非空 staging 和仍可读的旧文件。实际 Linux 访问权限的红/绿断言另已写入未运行的 Linux 验收测试，未声称在 Windows 验证内核权限。

## 上轮实际通过（8684d00，非本轮重跑声明）

- `python -B deploy/poke-life/test_upgrade.py`：22 项测试。含旧有成功/备份/健康/WS/重建测试，新增 config ID 双格式与严格拒绝、不同 manifest Digest 不得代替 Id、非法旧 ID 阻断、ENOSPC/EIO/只读在两个必要审计检查点阻止切换、切换后审计/日志失败仍恢复、恢复失败保留原始异常，以及显式 incompatible + 审计失败也不切换/不盲回滚。
- `node --test scripts/server-upgrade.test.mjs`：3 项测试，含 config ID 双格式严格规范化。
- actionlint 1.7.7：`server-upgrade.yml` 和 `server-upgrade-acceptance.yml`。
- Git Bash `bash -n deploy/poke-life/upgrade.sh`；所有新增/修改 Python 文件 AST 语法检查。
- `pnpm check`：类型、lint、18 个测试文件 / 77 项测试通过。
- 使用 `D:/oncew/poke_life/.local-tools/cargo` 与 `rustup`（仅进程环境）：`cargo fmt --all --manifest-path apps/desktop/src-tauri/Cargo.toml --check`、`cargo clippy --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-server --all-targets -- -D warnings`、`cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-server`（24 项测试）通过。本轮无 Rust 源码修改，未额外编译桌面端完整 workspace。

Python 的 Podman/容器检查 fixture 为按其裸 ID 输出形状构造的模拟数据，不是本机真实 Podman 抓取；所有外部系统命令均 mock。SQLite 完整性验证使用真实临时数据库。Windows 下 O_NOFOLLOW/flock 不测试内核行为，权限准备测试使用模拟 POSIX owner/mode/ACL 命令。

## 本轮实际通过与检查边界

- `python -B deploy/poke-life/test_linux_acceptance.py`：4 项可移植测试，验证沙箱配置拒绝生产路径、只映射 health/WS/备份服务边界并保留 main/upgrade、资源与旧 PIDFile 断言能发现偏差、真实临时 SQLite 下 success/rolled-back 审计和账号/设备数据保留断言能发现删除。Podman/systemd 和内核资源输出在此单元测试中为 mock，不能当作 Linux 集成结果。
- `python -B deploy/poke-life/test_upgrade.py`：22 项既有回归重跑通过。
- actionlint 1.7.7 验收工作流检查及 Python AST 语法检查通过；fixture 内嵌 server/backup 源码也单独做语法检查。
- `pnpm check` 重跑：类型、lint、18 个文件 / 77 项测试通过。
- 本轮未改变生产升级脚本、Rust 或前端代码；下方工作流尚未触发，不能把静态计划标为真实覆盖。

## 可执行但尚未运行的完整入口 Linux 验收

新增手动工作流 **Isolated server upgrade acceptance**（`.github/workflows/server-upgrade-acceptance.yml`），在无 production environment/凭据的独立 GitHub-hosted Ubuntu runner 上安装 Podman/ACL 后运行 `linux_acceptance.py --isolated-runner`。本地没有已确认安全可用的隔离 Linux，本轮没有触发该工作流或伪造隔离标记。

扩展计划在以下环节使用真实 Linux 系统调用、命令与文件，而非 mock：

- root 0700 上传拒绝 → 准备后仅穿越/写 staging；旧 ACL/敏感文件拒读；实际 flock/O_NOFOLLOW。
- old/new/bad 三个随机 revision 的 Docker build/save；只预装 old，new/bad 由未修改的 upgrade.main 实际校验 staging SHA256、root 私有复制和 Podman load，严格比对 config ID/平台/revision。
- 初始旧容器在任何切换前核对 health 200/ok、镜像版本、systemd、当前 conmon PIDFile/MainPID，以及 memory/CPU/PIDs/UID/GID/read-only/caps/no-new-privileges/回环绑定/挂载；成功和恢复后重复核对，PIDFile 必须变化。
- 临时非管理员账号 → 唯一正则参数 sudo wrapper → 未修改的 main；临时 sudo 规则拒绝任意命令和缺参入口，不授予通用解释器。
- 使用 SQLite 合成 accounts/devices（含授权摘要）及 root-only 兼容审批；临时 root oneshot SQLite backup 服务由实际 upgrade.backup 启动并检验成功、新快照、integrity 和表可读。
- old → new 真正成功；new → HTTP 503 bad 经实际 wait_verify 失败触发自动恢复 new，入口返回失败，验证 rolled-back/verify-new/verify-old 审计，不主动调用 recreate 伪造恢复。
- 每轮核对 SHA/config ID/tar hash、旧镜像/版本/旧 unit、实际新备份、保留旧镜像，并逐行比对当前库及备份的合成账号和设备授权记录。

测试适配器仅替换固定沙箱常量、备份 unit 名和外部网络边界：健康 URL 映射同一个 loopback health，WebSocket 使用 loopback 合成授权 fixture（真实 101/ready/错误 token 拒绝，但无 TLS）。不替换 main、upgrade、审批、归档校验、备份校验、审计、recreate 或自动恢复代码。只创建随机账号/组、`/var/lib/poke-life-acceptance-*`、临时 sudoers、独立 unit/镜像及合成 SQLite，在 finally 清理；不能在现有服务器执行。

仍未覆盖且不安全伪装为通过：生产固定 wrapper 安装/SSH/主机公钥、实际公网 TLS/nginx 路径/限流、真实 life-server 授权协议和跨版本数据库迁移、断电/SIGKILL/SSH 中断恢复。临时 sudo 测试不证明生产规则已安装；合成 SQLite 不证明 0.4.3 升级兼容；Ubuntu runner 不证明生产 SELinux 的 :Z relabel/enforcement。ENOSPC/EIO/只读仅保留单元故障注入，不在 runner 系统盘制造故障。Linux 流程未运行，其可执行代码不算通过证据；每个精确旧 config ID/新 SHA 的迁移与旧镜像重新打开证据仍是独立审批门禁，默认不批准。
