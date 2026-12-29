# 节奏陪练

小屋底部「动一动」、桌宠操作栏「动一动」进入。缺省每45分钟活跃时间邀请一次，
可开始随机动作、稍后10分钟或跳过；小屋设置、陪练页或桌面托盘均可关闭。
已有显式关闭设置保留。原小憩15秒入口仍在桌宠月亮按钮与右键中。

勾脚尖为左右双轨（两轨同拍表示双脚），握拳张手为单轨，呼吸随立体花苞与圆环舒展。
无需点音符或摄像头。可暂停、继续、换动作、提前结束；切后台或长时间停帧会暂停，
回来手动继续。完整播放准备、跟练和收尾后才记一次，不增加经验。保存失败请重试，
不要清除应用数据；同一轮重复提交不会增加次数。当天以开始时的本地日期归属。

## 配置和资源替换

- `packages/game-core/src/exercise-config.ts`：独立默认配置。页面ID引用stage/desk两种现有
  布局；动作ID分别引用renderer、icon、art和chart；谱面ID保存BPM、拍数、循环和拍点。
- `packages/game-core/src/exercise-example.ts`：新动作gentle-hands、gentle-four谱面84BPM、
  morning-desk页面的完整示例，沿用hands示意、图标和资源，不改时钟引擎。
- 更换默认配置：在ExercisePanel中将exerciseConfig引用替换为已导出的
  morningExerciseConfig；或由宿主通过组件公开applyConfig传入配置。校验失败不会清空
  正在播放的状态。这里没有合入原型配置实验室。
- 换布局只改页面layout（stage或desk），同一轮计时保留。新增同类动作复制动作条目，
  使用新ID并引用新chart；图标使用feet/hands/breath稳定ID，可独立替换。art是资源前缀，
  使用`/exercise/<art>-<frame>.webp`，脚部18帧、手/呼吸6帧；新增渲染类型才需要扩展视图。
- 配置入口使用contracts的exerciseConfigSchema校验引用、重复ID、节拍范围与通道/姿势
  兼容。game-core测试使用真正的晨光示例验证无需修改引擎即可完成新动作。

## 黏土关键帧生成

使用上游 [fournarin/claymation](https://github.com/fournarin/claymation) 的npm 1.5.0包，
MIT版权为2026 Narinthon Yangngam。只取claykit.js及许可，保存在scripts/vendor/claymation，
没有安装其agent技能或执行安装脚本。npm tarball shasum为
bb37ceb6296a6a5df430250a10f91b8e2264f42f。Three.js复用game-renderer的0.180.0，
浏览器与Playwright复用正式desktop开发依赖，不依赖demo。

原创建模源在scripts/exercise-clay-scene.mjs：鞋以脚跟为旋转支点、左右交替和同拍抬落；
手掌有独立手指关节弯曲；六片黏土花瓣从花苞展开。实际调用piece、sd及setupRenderer
生成黏土几何和材质，不是背景替换或图标缩放。定格图形按谱面相位切换，轨道与时钟
保持requestAnimationFrame连续推进。素材只含道具，像素小满沿用项目现有精灵。

```sh
pnpm install --frozen-lockfile
node scripts/generate-exercise-clay.mjs
pnpm check
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-server --test exercise
```

需要已安装Edge（Windows）及WebGL；脚本使用本机浏览器离线渲染，不用CDN。
30张320×240透明WebP共106304字节（约104KiB），每种动作打开时预加载其帧。
首次打开并不建模；失败时明确文案与图标降级，不影响计时。上游MIT许可同时随资源提供。

## 本轮验证与体验

本机隔离浏览器入口：http://127.0.0.1:5189/ 。这是正式前端加独立浏览器数据夹具，
不会写真实存档，首次练习完成后刷新仍保留该浏览器的隔离记录；不是原生存储验收。
Windows流程实测使用`.local-tools/poke-life-exercise-qa.exe`；最新源码构建另外保留为
`.local-tools/poke-life-exercise-qa-latest.exe`，先退出已运行的隔离测试实例再打开，避免
单实例机制继续使用旧测试进程。两者应用标识均为
com.hawkew.pokelife.exerciseqa，使用独立应用数据目录，未连接正式账号。
原生测试应用保留运行供体验；本机发布密钥、正式应用和此前被拒清理的数据未触碰。

真实浏览器截图保留在`.local-tools/exercise-{feet,hands,breath}-{desktop,narrow}.png`，
另有exercise-desk-layout.png、exercise-example-layout.png和原生exercise-native-pet.png、
exercise-native-complete.png。桌面1100×800和窄屏390×844已实检；窄屏纵向滚动，无横向溢出。
浏览器隔离测试覆盖三动作渲染、暂停冻结、中断不计、完整收尾、响应丢失重试及重开一次；
布局切换、静音控制及新晨光配置实检通过。后台暂停通过实际浏览器visibilitychange事件
注入验证；headless浏览器未产生真实document.hidden变化，不记作系统后台实测。

真实Windows Tauri/WebView2测试覆盖桌宠入口、暂停、中断无记录、完整26秒、同ID重试、
零经验与小屋刷新后一次计数。Rust真实回环服务测试覆盖绑定前历史保留、两设备同步、
上传响应丢失、数据库重开、备份恢复、冲突ID拒绝及零经验；不把它称为Android真机通过。
Android真机、真实系统后台切换、持续45分钟真实计时及真人动作舒适度仍待单独验收。
没有音频设备听感验收；默认静音，按钮及节拍调度已验证。
实际WebAudio节点复验：默认不创建敲击，开启后创建running状态的约35毫秒噪声源，
关闭后不再调度；没有修改系统音量或静音状态。同机重新生成30张关键帧的SHA256全部一致。

最终检查：前端29项、Rust workspace37项全部通过且无跳过，类型检查、ESLint、fmt、
Clippy（all-targets，警告视为错误）、Prettier、生产前端构建及独立标识Windows原生debug
构建通过。构建保留既有的大包体及Zod注释警告。未构建或安装Android本轮APK，未推送或发布。
