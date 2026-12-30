# 双端发布

入口是 Node.js `.mjs`，不依赖 PowerShell。Windows x64 NSIS 和 Android 正式签名通用 APK
共用 `pnpm deploy:release`；版本必须明确填写，所有源代码元数据必须一致。不执行参数缺省的发布。

```sh
pnpm install --frozen-lockfile
pnpm deploy:release --dry-run --version 0.5.3
pnpm deploy:release --preflight --version 0.5.3 --platform windows
pnpm deploy:release --preflight --version 0.5.3 --platform android
pnpm deploy:release --local --version 0.5.3
```

`--dry-run` 只校验源配置并显示计划，不调用外部工具、联网或写文件。
`--preflight` 检查工具、图标、版本与证书；不构建或推送。
`--local` 跑现有检查再构建、验证两端，输出 `dist/release/`；需要 Windows x64 主机同时具备两端工具。
也可加 `--platform windows` 或 `--platform android` 单独本地打包；单端输出不生成完整发布校验文件。
`--artifacts 路径` 可指定产物目录。已有安装包不会作为新构建的替代品。

正式发布只在明确指定以下模式时发生：

```sh
pnpm deploy:release --publish --version 0.5.4
```

先将桌面 `package.json`、Tauri 配置、Tauri 与各 crate 的 `Cargo.toml`、Cargo.lock 中本项目版本及
`docs/releases/current.json` 更新为同一版本并本地提交。脚本拒绝未提交变更、已有标签和版本不一致。
需要本机 Node 24、pnpm 10.28.2、Rust/MSVC 开发环境、Git 和已授权 `gh`。
本机先跑测试与 Rust 检查，通过后原子推送 `main` 与 `v版本` 标签，等待 Actions 完成双端构建与发布，
输出 Release 地址；正式发布通过 CI 构建，本机不需要 Android 签名秘密。
GitHub 仓库始终是 `HawkeW/poke_life`。本轮实现没有执行上述正式发布命令。

若原子推送被分支保护拒绝，没有远端局部推送；先通过正常 PR 合并，再对相同提交打标签发布。
推送失败可能留下本地标签，核对远端后手动处理，脚本不自动删除或覆盖标签。
若等待中断，在 GitHub Actions 查看对应提交即可，不要重推同一标签。

## 环境与签名

Windows：MSVC、Windows SDK、WebView2、Rust `x86_64-pc-windows-msvc`。
NSIS 解包验证使用锁定的 `7zip-bin-full` 开发依赖，不需要额外安装 7z 或配置其 PATH。
Android：JDK 17（含 `keytool`）、SDK Platform 36/37、Build Tools 37.0.0、NDK 28.2.13676358，
Rust `aarch64-linux-android` 与 `x86_64-linux-android`；设置 `JAVA_HOME`、`ANDROID_HOME`、`NDK_HOME`。
生成项目后每次构建会覆盖 applicationId/namespace、原生源路径和签名配置，防止旧生成树残留不同包名。
Android `versionCode = major * 1000000 + minor * 1000 + patch`，沿用
[Tauri 版本规则](https://v2.tauri.app/reference/config/#androidconfig)，minor/patch 限 0–999。

GitHub `release` environment 配置下列 secrets（应沿用既有正式证书，本工具不生成新证书）：
若配置了该环境的分支/标签限制，需允许 `main` 和 `v*`；仓库/组织策略需允许发布 job 申请 `contents:write`。

| Secret                      | 内容                           |
| --------------------------- | ------------------------------ |
| `ANDROID_KEYSTORE_BASE64`   | 既有正式 keystore 的 Base64    |
| `ANDROID_KEYSTORE_PASSWORD` | keystore 密码                  |
| `ANDROID_KEY_ALIAS`         | 正式签名 key 的 alias          |
| `ANDROID_KEY_PASSWORD`      | key 密码                       |
| `ANDROID_CERT_SHA256`       | 预期正式证书 SHA-256，可含冒号 |

本地 Android 构建用 `ANDROID_KEYSTORE_PATH` 指向现有 keystore，另设置表中除 Base64 外四项变量。
预检通过 `keytool` 对照证书，构建后 `apksigner verify` 再核对 APK 的实际签名证书。
密码只通过环境变量传入 Gradle，不进入参数、生成文件和日志；带签名构建的错误仅报告命令失败。
CI 临时 keystore 权限 600，使用结束始终清理。PR/main 检查与 Windows 构建没有签名秘密。
发布 job 仅用证书指纹及自动 `GITHUB_TOKEN`，不接触私钥；仅该 job 有 contents:write。

## CI 与失败处理

PR/main 自动执行既有前端、demo、资源测试与 Rust fmt/clippy/test，加上发布脚本测试。
标签 `v*` 自动发布；手动从 main 运行 Release，填写相同版本，默认只保存两端 Actions artifacts；
只有明确选择 publish 才发布，且必须已有同版本标签指向当前提交。
标签提交必须属于 main；两端构建都依赖检查成功。相同版本的标签/手动任务共用互斥组并排队，
第二次遇到已有 Release 会拒绝覆盖，不自动替换资产。

Windows 在安装包内解出实际 exe，检查 PE x64、应用 ID 和文件版本；
Android 检查实际 APK applicationId/versionName/versionCode、ARM64+x86_64、非调试以及证书指纹。
同时用 JDK 的 `jar` 解出两份实际原生库，核对 ELF 64 位与 ARM64/x86_64 machine，避免只相信 ABI 目录名。
DEX 中也必须存在 `com.oncew.pokelife.MainActivity`；证书检查兼容旧版与 SDK 37 的 signer 输出格式。
双端 manifest 绑定同一源码提交和 SHA-256；发布 job 重验哈希与 APK 签名，生成 `SHA256SUMS.txt` 和中文说明。
Windows 内容验证在 Windows builder 执行，发布 Linux job 通过 Actions 同次运行产物及哈希接续信任。
全部成功才创建带完整资产的草稿，核对资产集合完整才公开。任一阶段失败不公开半成品；
上传失败可留下私有草稿，维护者检查并显式删除失败草稿后，重跑同一版本任务。

测试：`pnpm test:release` 覆盖隔离目录、生成项目幂等处理、版本/ID/ABI/哈希拒绝、工作流 YAML 静态校验、
模拟发布成功/重复版本/上传失败/缺少资产；不接触真实存档或远端服务。

应用标识统一 `com.oncew.pokelife`，Windows CLI 默认也使用此目录。
系统视为新应用，Android 新旧包可并存；不探测、迁移、复制或删除旧应用数据，已有进度使用现有云同步。
Windows 尚无 Authenticode 签名，可能出现 SmartScreen 提示；macOS 保留本地构建，不在双端自动发布范围。
本机未具备 Rust/Android 工具链时，只能验证前端、脚本和模拟发布，不能宣称已验证实际安装包或真机运行。

## 独立服务端入口

`pnpm deploy:server --dry-run` 只显示现有部署计划。
仅在已确认的目标 Linux 主机、以 root 并准备好 `/opt/poke-life/staging` 后，
`pnpm deploy:server --execute-local-initial-install` 才执行既有 `deploy/poke-life/deploy.sh`。
该脚本仍是现有镜像版本的首次安装流程，有容器/数据库会拒绝；升级按
[服务器运维文档](../deploy/poke-life/README.md)操作。客户端发布不调用此入口，不猜主机、不通过 SSH 自动部署。
