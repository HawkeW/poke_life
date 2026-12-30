# 发布入口本地验证

基线 `origin/main` 5267102；2026-12-30，Windows x64，Node 24.21.0、pnpm 10.28.2。
原生工具实测：rustc/cargo 1.101.0、JDK 17.0.21.1、Android Build Tools 37.0.0、NDK 28.2.13676358。

实测通过：

- `pnpm check`：类型、lint、18 个测试文件共 77 项。
- `pnpm test:release`：20 项；隔离临时目录、源版本/包名、生成项目、PE/APK/ELF 验证逻辑、
  产物提交/哈希、私钥临时文件隔离与清理、模拟发布及失败关闭、工作流 YAML 静态规则。
- `pnpm web`：生产构建成功，有既有大 chunk 提示。
- `npm ci --prefix demo`、`npm test --prefix demo`：2 项通过。
- `pnpm exec prettier --check apps/desktop/src apps/desktop/tools packages`。
- 官方 `actionlint` v1.7.7 检查两个新工作流，无诊断；`git diff --check` 通过。
- `pnpm deploy:release --dry-run --version 0.5.3`、`pnpm deploy:server --dry-run`。

首次预检因 PATH 未配置报 `spawnSync cargo ENOENT`；随后找到并使用本机已有工具，已解除该限制。
仅配置子进程环境：`RUSTUP_HOME`/`CARGO_HOME` 指向主仓库 `.local-tools/rustup`/`cargo`，
`JAVA_HOME` 指向 `.local-tools/jdk`，`ANDROID_HOME` 指向 `.local-tools/sdk`，
`NDK_HOME` 指向其中 `ndk/28.2.13676358`，Gradle 缓存复用 `.local-tools/gradle`。
签名变量从既有本地来源载入子进程，未复制、输出秘密或修改全局环境。

原生补验：

- 双端 `--preflight` 通过，既有 keystore 公共证书指纹与历史正式 APK 一致。
- Rust workspace `fmt --check`、Clippy `-D warnings` 和全部 49 项测试通过。
- 实际执行 `pnpm deploy:release --local --version 0.5.3`，完整命令退出 0，构建工作树独立 target，不启动应用。
- Windows NSIS 已生成，解包实际 `poke-life.exe` 核验 x64、`0.5.3`、`com.oncew.pokelife` 通过。
- Android release 通用 APK 的实际 applicationId `com.oncew.pokelife`、versionName `0.5.3`、versionCode `5003`，非调试。
- APK DEX 存在 `com.oncew.pokelife.MainActivity`，两份实际原生库分别通过 ARM64/x86_64 的 ELF64 检查。
- `apksigner verify` 通过（V2），公共证书 SHA-256 与历史正式证书一致：
  `65c7821a0f438d2dcf819e8ca58ef4119d5b22c19aea9338499738b21dc656d0`。
- 随后单独运行 `pnpm deploy:release --verify --version 0.5.3`，再次解包与验证，退出 0。

最终产物在本工作树 `dist/release/`，两份 manifest 均绑定代码提交 `4f4c751e35b19355a5057efe9d34348656be5c5d`。
目录还包含 `SHA256SUMS.txt`、`release-notes.md`、`windows.json` 和 `android.json`。

| 产物                          |     字节数 | SHA-256                                                            |
| ----------------------------- | ---------: | ------------------------------------------------------------------ |
| `poke-life-0.5.3-windows.exe` |  8,577,809 | `f3f8a3d6c04cc39bb8e64100642b084074709cdd9bf7a6c00306d4656fbcc540` |
| `poke-life-0.5.3-android.apk` | 51,310,276 | `79260ccac83180c23c385d8e54b217693ebf42a714aaa6fa5e8c6058a3e29061` |

实测修复：本机未配 7z，改用锁定的完整 NSIS 解包依赖；SDK 37 使用 `V2 Signer:` 标签，
原解析器误报证书不匹配，修复后兼容新旧格式并拒绝多证书歧义。补充实际 ELF、DEX 校验与阶段提示。

边界：没有运行线上 Actions、GitHub draft/public 发布或生产部署；相关流程只有静态检查与模拟发布验证。
没有安装或启动 Windows/Android 应用、真机 UI 或云同步验收。Windows 未配置 Authenticode。
CI 仍需维护者按[发布指南](../release.md)配置 `release` 环境、五个 Android secrets 和允许的分支/标签/权限。

没有推送、创建标签/Release、修改远端 secrets、访问真实存档或部署服务器。
没有新增数据目录回退、探测、复制、迁移或同步触发。旧版本验证记录保持历史原文。
