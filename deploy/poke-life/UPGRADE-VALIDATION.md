# 本地验证记录

基线：`f1a50ab2b5ccfcf5cc77c3da5c3860a4f26e0876`。未连接生产、未推送、未改远端配置或密钥、未触发真实部署。

已通过：

- actionlint 1.7.7：`.github/workflows/server-upgrade.yml`。
- Git Bash `bash -n deploy/poke-life/upgrade.sh`。
- Node 内置测试：2 项，标签剥离、SHA/参数注入拒绝、SSH 必填项及专用账号验证。
- Python unittest：11 项，临时目录隔离，外部命令均 mock；覆盖成功、校验和失败、错误镜像架构、备份失败、无新备份、真实 SQLite 快照完整性、未知兼容性拒绝、重建/健康/授权失败触发旧镜像恢复、恢复失败、每次重建生成不同 PIDFile unit；另验证精确健康状态/正文及模拟 TLS WebSocket 的 101/401、ready/错误帧和只发送 GET。
- `pnpm check`：类型、lint、18 个测试文件 / 77 项测试通过。

已尝试但未执行成功：README 要求的 cargo fmt、workspace clippy、workspace test；本机未安装 cargo。新工作流会在无密钥 runner 对所选版本运行 fmt、life-server clippy 与测试。

未覆盖：真实 Linux flock/O_NOFOLLOW 内核行为、Podman 导入与重建、systemd unit/PIDFile 集成、受限 sudo/SSH 上传、实际 TLS/授权服务、数据库跨版本迁移兼容性。Windows 测试仅为状态机故障注入，不能代替隔离 Linux 全链路演练。生产配置前必须补齐这些演练，特别是为每个精确旧镜像/新 SHA 配对取得数据库兼容证据；默认空审批表阻止升级。
