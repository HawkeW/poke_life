# 同一源码提交发布客户端与服务端归档

## 决策

沿用现有 Release 标签入口，在同一次 Actions 运行中构建 Windows x64 NSIS、正式签名 Android 通用 APK 和 `Dockerfile.sync` 的 Linux amd64 Docker save 归档。
服务端归档使用完整源码 SHA 标签与 revision label，独立于签名环境和生产凭据；删除签名前的重复 Android 调试构建。

三个产物分别携带绑定版本、源码 SHA 和 SHA-256 的 manifest，汇总阶段检查实际镜像 config、平台、标签与加载后 ID，再生成统一校验清单和中文说明。
发布沿用先创建草稿、确认全部资产完整再公开的保护。发布镜像不代表批准生产切换；生产部署仍由独立入口控制。

## 影响

单次版本发布提供可供 Podman 加载的镜像归档，无需第二次触发服务端构建或提供部署表单。
完整本地发布验证增加 Linux Docker 引擎与 Python 3 依赖，CI 的汇总和公开任务也会加载归档验证身份，但不会运行容器或连接生产。
