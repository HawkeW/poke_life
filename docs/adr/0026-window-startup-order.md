# 窗口在存档就绪后创建

Tauri 2 在调用应用的 `setup` 钩子之前就创建配置里的窗口。桌宠页和手机小屋页在挂载时立刻读取存档，如果那时 `Store` 还没有被 `manage`，原生命令会取不到状态并让进程 abort，而不是返回错误。实测在隔离 QA 构建里第二次启动小屋窗口时会 panic：`state() called before manage() for life_store::store::Store`。

因此配置窗口一律标记 `create: false`，由 `setup` 在 `manage(Store)` 之后用 `WebviewWindowBuilder::from_config` 创建。桌宠窗口仍在同一钩子里显示，小屋窗口继续由 `open_room` 命令按需打开，创建顺序与原先一致。

这条约束适用于全部平台：桌面配置里的桌宠窗口和 Android 配置里的小屋窗口都用同样方式延后创建。`setup` 之前不应有任何窗口能调用存档相关命令。
