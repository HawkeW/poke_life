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
Android：JDK 17（含 `keytool`）、SDK Platform 37（安装包名 platforms;android-37.0）、Build Tools 37.0.0、NDK 28.2.13676358，
Rust `aarch64-linux-android` 与 `x86_64-linux-android`；设置 `JAVA_HOME`、`ANDROID_HOME`、`NDK_HOME`。
生成项目后每次构建会覆盖 applicationId/namespace、原生源路径和签名配置，防止旧生成树残留不同包名。
Android `versionCode = major * 1000000 + minor * 1000 + patch`，沿用
[Tauri 版本规则](https://v2.tauri.app/reference/config/#androidconfig)，minor/patch 限 0–999。

GitHub `release` environment 配置下列 secrets（应沿用既有正式证书，本工具不生成新证书）：
受保护环境仅允许 `main` 分支和 `v[0-9]*.[0-9]*.[0-9]*` 标签模式；上下文检查再严格限制为稳定版本 `vX.Y.Z` 且属于 main。
要求所有者 `HawkeW` 手动审批，禁止管理员绕过；允许所有者审核自己触发的运行，避免单一所有者无法完成审批。
仓库/组织策略需允许发布 job 申请 `contents:write`。密钥只能设置在该 environment，不设置仓库级副本。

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
标签 `v*` 自动发布；手动从 main 运行 Release，填写相同版本，默认 `publish=false` 为纯验证：构建并签名双端、
汇总重验实际标识/签名/架构/哈希，保存 `validated-release` artifact（含校验清单和中文说明），不创建 Release 或标签；
只有明确选择 publish 才发布，且必须已有同版本标签指向当前提交。
正式密钥的签名验证同样需要审批：在运行页点击 **Review deployments**，选择 `release`，由 `HawkeW` 审核提交后批准。
审批前签名 job 不会执行或取得环境密钥；签名 builder 先按环境中的期望指纹验证证书，再将公开证书证据写入产物 manifest。
纯验证汇总 job 只接受同一次运行中受保护 builder 的产物，按 manifest 重验签名、哈希与提交；不接触环境或私钥，不在源码保存密钥值。
第三方 Actions 固定完整提交 SHA，更新时审查后再修改，不使用浮动标签。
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

## v0.5.4 同次发布的服务端归档

单一版本入口仍是 `pnpm deploy:release --publish --version 0.5.4`，标签触发一次 Release 工作流。
Windows x64 NSIS、正式签名 Android 通用 APK（`com.oncew.pokelife`、5004、沿用旧证书）和服务端均从该运行的同一 SHA 构建。
删除签名前单独的 Android 调试 APK 构建；签名任务自身安装并验证 SDK，检查通过后只构建一次正式 APK。
现有 main 手动验证入口保留用于排障，不是正常发布所需的第二次触发或额外表单。

服务端 job 复用 `Dockerfile.sync` 和已有 Docker build/save 方式，在 GitHub Runner 构建 Linux amd64 镜像，
标签为 `localhost/poke-life-sync:<完整 SHA>`，归档名为 `poke-life-0.5.4-server-<完整 SHA>.tar`。
它没有 environment、签名秘密或生产凭据，也不依赖 Android 签名任务；所有构建均依赖完整检查。
构建和汇总时检查归档实际 config 哈希、Linux amd64、加载后的镜像 ID、SHA 标签和 revision label。
归档采用 Docker save 格式，可用 `podman load -i <归档>` 加载；本地完整打包也需要 Linux Docker 引擎及 Python 3。

最终 Release 包含三个二进制产物、三个 JSON manifest 和统一 `SHA256SUMS.txt`，中文说明置于 Release 正文。
草稿必须具备全部七项非空资产才公开；缺失服务端归档、校验不符或不同源码 SHA 都会拒绝。
新增只读成长月历与周报，原始音频保留。本轮没有改变存档格式。
双端包名变化需要新安装，无自动迁移；先在旧应用同步并导出备份，再连接新应用。

本流程只发布服务端镜像，**生产切换继续暂停**，不触发 `server-production` 环境、不执行部署入口、不连接生产。
生产升级仍须独立授权，不能把此处的归档构建视为部署批准。

## 独立服务端入口

### 固定 v0.5.4 的手动恢复

仅在修复及恢复入口独立复审、提交进入 main、原运行 Android 经用户批准且成功上传后使用现有 Release 手动入口：version=`0.5.4`、publish=`true`、recovery=`true`，其余版本不支持此恢复方式。
恢复 job 本身继续要求 `release` 环境人工审核；未获审批不执行，也不代批原运行。
原 `v0.5.4` 标签不动，应用源码固定 `97cadb36fba37d9cef2876eb2bf8897490057f33`，受信工具固定 `9523b1c9abe4bea18bb36f522e80369f7bc57429`。
只复用原运行 `52906576077` 的唯一、来源与摘要通过验证的 Windows/Android artifact；Android 尚未就绪时立即拒绝，不等待、不重复构建。
服务端从原应用目录构建，使用修复工具完成构建/汇总/草稿七附件校验及同 ID 公开；发布正文记录双 SHA 与来源。
这是经过约束的新 main 恢复编排，不是原失败运行采用了新代码；因此保留标签不必更换应用版本，但普通 rerun 无法修复旧脚本。
详见[故障与恢复验证](verification/v0.5.4-server-recovery.md)。它没有任意源码或产物来源输入，也不触及生产。

`pnpm deploy:server --dry-run` 只显示现有部署计划。
仅在已确认的目标 Linux 主机、以 root 并准备好 `/opt/poke-life/staging` 后，
`pnpm deploy:server --execute-local-initial-install` 才执行既有 `deploy/poke-life/deploy.sh`。
该脚本仍是现有镜像版本的首次安装流程，有容器/数据库会拒绝；升级按
[服务器运维文档](../deploy/poke-life/README.md)操作。客户端发布不调用此入口，不猜主机、不通过 SSH 自动部署。
