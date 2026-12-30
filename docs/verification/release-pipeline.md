# 发布入口本地验证

基线 `origin/main` 5267102；2026-12-30，Windows x64，Node 24.21.0、pnpm 10.28.2。

实测通过：

- `pnpm check`：类型、lint、18 个测试文件共 77 项。
- `pnpm test:release`：17 项；隔离临时目录、源版本/包名、生成项目、PE/APK 验证逻辑、
  产物提交/哈希、私钥临时文件隔离与清理、模拟发布及失败关闭、工作流 YAML 静态规则。
- `pnpm web`：生产构建成功，有既有大 chunk 提示。
- `npm ci --prefix demo`、`npm test --prefix demo`：2 项通过。
- `pnpm exec prettier --check apps/desktop/src apps/desktop/tools packages`。
- 官方 `actionlint` v1.7.7 检查两个新工作流，无诊断；`git diff --check` 通过。
- `pnpm deploy:release --dry-run --version 0.5.3`、`pnpm deploy:server --dry-run`。

阻塞与未验证：本机找不到 cargo，Windows 预检明确报 `spawnSync cargo ENOENT`；
未配置 Android SDK/NDK、JAVA_HOME 与签名秘密。因此 Rust fmt/clippy/test、真实 NSIS/APK 构建、
实际产物 ID/版本/证书验证及 Android 真机启动尚未执行；CI 已配置这些构建/产物验证门禁，
脚本测试里的 PE/APK 是合成样本，不能替代真实产物验收。

没有推送、创建标签/Release、修改远端 secrets、访问真实存档或部署服务器。
没有新增数据目录回退、探测、复制、迁移或同步触发。旧版本验证记录保持历史原文。
