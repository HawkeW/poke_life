# Android 体验版 v0.5.3

正式签名 APK、统一包名 `com.oncew.pokelife` 及 CI 见[发布指南](release.md)。包名变更后系统视为新应用，旧包可并存，不修改旧数据；已有进度使用现有云同步。

启动后直接进入小屋。单指拖动转动视角，双指缩放，点门去小星球。点「今日任务」展开清单，点头像看经验。设置中可安排一次 45 分钟后小憩或 1 小时后喝水，后一项会替换前一项。系统省电策略可能延迟通知。拒绝通知权限不影响打卡。

手机、Windows 和 Mac 默认分别存档，可在设置中启用[存档同步](sync.md)，交换连接后的喝水、新任务、模板和技能。退出应用后进度保留，清除应用数据或卸载可能丢失本机进度。调试包仅供测试，覆盖安装时请使用相同签名。电脑上的 Agent CLI 也会通过该电脑的连接设置补传任务。已有 v0.4.0 调试 APK 不包含 v0.4.1 至 v0.4.3 功能，需要重新构建。

## 构建

Android 与桌面端共用 [`apps/desktop/src/config.ts`](../apps/desktop/src/config.ts) 的
`defaultSyncServer`，目前预填 `https://notes.oncew.com/poke-life`。未绑定存档可在设置中
修改，已有绑定的服务地址优先；不会自动登录。修改默认值需重新构建并安装 APK，
旧 APK 不会自动更新该值，也可在尚未绑定时手动填写。详见[连接设备](sync.md#连接设备)。

沿用[桌面工程](../apps/desktop/README.md)的 Node、pnpm 和 Rust 环境。另备 JDK 17、Android SDK Platform 37（安装包名 platforms;android-37.0）、Build Tools 37.0.0、Platform Tools 和 NDK 28.2.13676358。设置 JAVA_HOME、ANDROID_HOME、NDK_HOME，最后一个指向 NDK 的具体版本目录。把 platform-tools 加到 PATH。

在仓库根目录执行以下命令。首次构建需联网下载 Gradle 和 Maven 依赖。

```sh
pnpm install --frozen-lockfile
rustup target add aarch64-linux-android x86_64-linux-android
pnpm android:init
pnpm android:apk
```

`android:init` 仅用于第一次生成 Android 工程。生成目录 `apps/desktop/src-tauri/gen/android/` 由 Tauri 管理。构建脚本会从桌面图标生成启动图标，并复制受版本管理的 [MainActivity](../apps/desktop/src-tauri/android/MainActivity.kt) 来避开系统栏和软键盘。以后修改代码，直接执行 `pnpm android:apk`。调试包包含 ARM64 和 x86_64，最低 Android 8.0，3D 场景需要支持 WebGL 2 的系统 WebView。

## 验收

在已启用 USB 调试的测试机或模拟器上安装。连接多台设备时用 `adb -s 设备序列号` 指定目标。

```sh
adb install -r apps/desktop/src-tauri/gen/android/app/build/outputs/apk/universal/debug/app-universal-debug.apk
adb shell am start -n com.oncew.pokelife/.MainActivity
```

1. 竖屏进入工位，旋转、缩放，点门去小星球，再回办公室。
2. 记一杯水，添加并完成一项任务，检查头像附近的经验和时钟里的记录。
3. 强制停止再启动，核对杯数、任务勾选和经验。重复启动不应再次发奖。
4. 在设置中允许通知，预约小憩，再改为喝水。检查系统只保留一条安排，取消后清空。

v0.4.3新增邀请注册、设备列表、二维码图片识别和备份恢复。真机验收时分别验证拍摄/选择
配对图片、核对地址后连接、本机与云盘文件导出复读、选择备份预览和确认恢复，取消时
存档不变。当前没有已连接的USB或无线ADB设备，这些项目尚未通过真机验收。
