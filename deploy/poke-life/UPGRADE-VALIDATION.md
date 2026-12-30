# 本地验证记录

本轮基线：`066f3258be779c1b12863896a8f3a23c01a6cd12`。按指定 REVIEW.md 修复三个 P1，未连接生产、未推送、未改真实系统配置或密钥、未触发真实部署/Actions。所有故障注入仅使用临时目录及合成数据。

## 红绿回归

将同一测试套件定向绑定 `git show 066f325:deploy/poke-life/upgrade.py` 的内存模块，不修改基线或工作区文件，实际观察到：

- Docker 带前缀输入 + Podman 裸 Id 的黑盒测试在基线报 `loaded image identity mismatch`，修复后通过。
- 在公共文件 API 注入 ENOSPC(28)、EIO(5)、EROFS(30)，基线的回滚审计写入掩盖原始 RuntimeError；修复后保留同一个原始异常对象并执行新/旧镜像各一次 recreate。
- root 0700 旧布局回归在基线缺少准备/预检 API 而失败；修复后通过 POSIX 元数据模拟，验证先封闭旧条目、最后授予 0710 穿越，并拒绝非空 staging 和仍可读的旧文件。实际 Linux 访问权限的红/绿断言另已写入未运行的 Linux 验收测试，未声称在 Windows 验证内核权限。

## 本轮实际通过

- `python -B deploy/poke-life/test_upgrade.py`：22 项测试。含旧有成功/备份/健康/WS/重建测试，新增 config ID 双格式与严格拒绝、不同 manifest Digest 不得代替 Id、非法旧 ID 阻断、ENOSPC/EIO/只读在两个必要审计检查点阻止切换、切换后审计/日志失败仍恢复、恢复失败保留原始异常，以及显式 incompatible + 审计失败也不切换/不盲回滚。
- `node --test scripts/server-upgrade.test.mjs`：3 项测试，含 config ID 双格式严格规范化。
- actionlint 1.7.7：`server-upgrade.yml` 和 `server-upgrade-acceptance.yml`。
- Git Bash `bash -n deploy/poke-life/upgrade.sh`；所有新增/修改 Python 文件 AST 语法检查。
- `pnpm check`：类型、lint、18 个测试文件 / 77 项测试通过。
- 使用 `D:/oncew/poke_life/.local-tools/cargo` 与 `rustup`（仅进程环境）：`cargo fmt --all --manifest-path apps/desktop/src-tauri/Cargo.toml --check`、`cargo clippy --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-server --all-targets -- -D warnings`、`cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-server`（24 项测试）通过。本轮无 Rust 源码修改，未额外编译桌面端完整 workspace。

Python 的 Podman/容器检查 fixture 为按其裸 ID 输出形状构造的模拟数据，不是本机真实 Podman 抓取；所有外部系统命令均 mock。SQLite 完整性验证使用真实临时数据库。Windows 下 O_NOFOLLOW/flock 不测试内核行为，权限准备测试使用模拟 POSIX owner/mode/ACL 命令。

## 可执行但本轮未运行的 Linux 验收

新增手动工作流 **Isolated server upgrade acceptance**（`.github/workflows/server-upgrade-acceptance.yml`），在无 production environment/凭据的独立 GitHub-hosted Ubuntu runner 上安装 Podman/ACL 后运行 `linux_acceptance.py --isolated-runner`。本地没有已确认安全可用的隔离 Linux，本轮没有触发该工作流或伪造隔离标记。

该测试设计实际验证：Docker-save → Podman-load 的 config ID 一致性（不取 manifest Digest）、root 0700 的上传失败断言 → 最小权限准备后普通账号可写 staging、不可列举/修改父目录或读取带旧 ACL 的敏感 fixture、真实 flock/O_NOFOLLOW、真实 systemd/Podman 新镜像重建与旧镜像恢复、两次 PIDFile 不同且匹配当前 conmon、本机 HTTP 200/ok、保留合成数据。只创建随机命名账号/组、`/opt/poke-life-acceptance-*`、测试 unit 和测试镜像，在 finally 清理；不能在现有服务器执行。

仍未覆盖：真实生产 SSH/sudo 策略、主机公钥配置、实际公网 TLS/授权 WS、真实跨版本数据库迁移、断电/SIGKILL/SSH 中断恢复。Linux 流程未运行，其可执行代码不算通过证据；每个精确旧 config ID/新 SHA 的迁移与旧镜像重新打开证据仍是独立审批门禁，默认不批准。
