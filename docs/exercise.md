# 节奏陪练

小屋底部「动一动」、桌宠操作栏「动一动」进入。缺省每45分钟活跃时间邀请一次，
可开始随机动作、稍后10分钟或跳过；小屋设置、陪练页或桌面托盘均可关闭。
已有显式关闭设置保留。原小憩15秒入口仍在桌宠月亮按钮与右键中。

勾脚尖为左右双轨（两轨同拍表示双脚），握拳张手为单轨，呼吸随立体花苞与圆环舒展。
首屏极简文案「跟着节奏动起来」，三种玩法为「抬脚」「握拳」「呼吸」，分别对应左右脚方向提示、
握拳张手与呼吸圆环。无需点音符或摄像头可暂停、继续、换动作、提前结束；切后台或长时间停帧会暂停，
回来手动继续。完整播放准备、跟练和收尾后才记一次。保存失败请重试，
不要清除应用数据；同一轮重复提交不会增加次数。当天以开始时的本地日期归属。
小屋与桌宠入口、陪练页顶部显示今日次数，点开可查看按日期和动作汇总的运动记录，
记录只来自已保存的正式完成记录，不另建存档。

## v0.5.2 时长、速度与经验

三动作开练前可独立选择20秒、1分钟（默认）、3分钟或5分钟，以及0.8×、1×（默认）或1.2×。
调速不改变总时长。预拍和收尾包含在所选时长内，活动段在完整动作周期后结束；握拳张手后
收尾，呼吸呼气后收尾，余量留作放松。运行、暂停或待保存时不能更改时长速度。

三种内置动作每天共用前8次奖励，与喝水互不占用：第1–7次每次5人生、5健康，第8次15人生、
5健康；第9次起只计次。因此运动每天最多50人生、40健康，喝水仍有自己独立的同额额度。
自定义动作继续只计次。升级前已保存的无奖记录，以及升级前原生预留的待保存轮次均不追发，
也不消耗新奖励额度；新版本开始的新轮次才有资格。暂停或提前结束不产生完整记录或奖励。

完成页显示本次实际原生人生和健康经验；运动历史按动作汇总经验，完整的分配和更正可在
经验流水查询。离线时奖励按当前可见完整记录先结算，联网合并后按完成受理时间和会话标识
确定顺序，超额或第8次归属变化通过可查的正负经验流水更正，不再次叠加。不同设备时钟偏差
可能影响哪一轮获得第8次额外奖励，但相同完整记录集合的结果一致，总额不超限。

日期仍在开始时冻结；跨午夜的同一轮归原日期，新一天新开的轮次使用新额度。未绑定轮次
与其经验仅保留在原本机，不因后来绑定而上传；每个本机世界将其可见的私有与同步记录共同
纳入每日上限，私有记录不同的设备可能有不同的逐轮分配，但不会合并或泄露私有历史。

现有v0.5.1服务端无需升级：任务事件和零经验任务计划协议不变，只增加服务端原样保留的
完成来源元数据；运动经验由新版原生端确定性投影并持久化。旧客户端不结算新运动经验，
各客户端需升级才能得到一致奖励展示。备份包含完整记录、来源和经验流水，恢复后同步沿用
原事件标识，不重发或重复奖励。详见[ADR 0020](adr/0020-exercise-rewards.md)。

开发验证时可把真实原生经验流水导出给浏览器回归（路径应指向隔离临时目录）：

```powershell
$env:EXERCISE_REWARD_UI_FIXTURE="$env:TEMP/exercise-native-fixtures.json"
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-store three_actions_share_eight_rewards
$env:EXERCISE_QA_URL='http://127.0.0.1:5194/'
node scripts/check-exercise-rewards.cjs
```

浏览器脚本读取原生第1、8、9次真实快照，在独立上下文模拟IPC响应丢失，实际播放20秒并
核对完成页与历史；它不启动正式应用或访问真实存档。生产预览服务需由开发者先启动。
`check-exercise-long.cjs` 保留每次独立命名的完整原始数据与摘要，分别对旧15–299秒窗口和
整局分段锚定帧保留45ms硬门槛，同时记录rAF间隔、长帧时段和提交工作耗时；失败也保留。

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

## v0.5.0–v0.5.1 历史验证与体验

本机隔离浏览器入口：http://127.0.0.1:5190/ 。这是正式前端加独立浏览器数据夹具，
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
首轮没有音频设备听感验收；当时默认静音并使用约35毫秒噪声敲击。第二轮已替换为原创伴奏
与分动作瞬态，静音默认跟随全局声音设置，用户主动选择优先；见「配乐与原始录音」和
「第二轮节奏打磨验证」。音乐听感与节奏舒适度仍待主人实测。同机重新生成30张关键帧的
SHA256全部一致。

首轮最终检查为前端29项、Rust workspace37项通过；第二轮已扩充到前端33项、Rust 42项，
详见「第二轮节奏打磨验证」。构建保留既有的大包体及Zod注释警告。

## 归属与待存复审修复

3bd8dfd隔离复现：未绑定时生成完成记录、IPC尚未写入就失败，绑定后再调用旧保存接口，
待上传从期望0变为2（创建、完成）。复现位于保留的旧版稀疏工作树
`.local-tools/exercise-review-repro`，测试名为
`unbound_completion_failed_before_ipc_then_bound_retry_must_stay_local`。

新实现开始前由原生事务预留归属及记录，v2待存包只包含世界UUID、账号UUID/服务地址和
记录，不含密码或令牌。为了在完成时IPC不可用时仍有可靠归属，一轮练习保守地冻结
开始时的世界与绑定：未绑定开始的练习，即使随后绑定，也只在原世界本机计一次。
当前世界或已绑定身份不符时原生事务拒绝写入。绑定前记录显式标记本机历史，进入
当前已绑定存档后仍不进入任务上传队列；正常绑定后开始的新练习继续复用任务同步。

旧无归属待存记录：原生同ID同内容已存在时仅确认，不重复写；未找到时保留到
`poke-life/exercise-legacy-pending`隔离区，不按当前账号补记。需人工核对原始归属再决定
恢复路径，不能通过重新预留到当前账号来补传。v2归属不匹配则继续保留待存包并拒绝保存。
恢复另一个世界的备份会替换归属信息，不能把原世界的待存意图写进恢复后的世界。

配置切换、换动作和新开一轮共用待存锁，不再依赖提示文案判断是否有意图。保存失败、
包括localStorage不可写时，完整意图仍在内存，不可被配置切换重置；重试使用相同ID、
记录和归属。若浏览器存储与原生IPC同时不可用且进程被终止，无法从内存恢复完整结束
事实，不承诺此时自动补记；保留原生预留也不会把未完成练习自动算作完成。
入口消费已原子化，8个并发消费者仅一个取到true；面板已打开时后续入口不重置当前一轮。

复验命令：

```sh
pnpm check
cargo test --locked --manifest-path apps/desktop/src-tauri/Cargo.toml -p life-server --test exercise_origin --test exercise
cargo test --workspace --locked --manifest-path apps/desktop/src-tauri/Cargo.toml
```

新增5项原生回归覆盖失败后绑定重试与数据库重开、本机只计一次且上传为0、世界/账号/
篡改归属拒绝、旧待存仅确认已提交、备份换世界和8消费者竞争。原有真实回环同步测试
继续覆盖绑定后的正常同步、响应丢失及两端去重。浏览器组件用真实4秒配置播放完成，
注入存储与IPC失败后applyConfig返回false，恢复后原记录重试一次成功，才允许切布局。
旧待存的浏览器启动迁移验证两条路径均没有调用完成写入；截图为
`.local-tools/exercise-review-retry.png`，没有操作真实存档。

## 配乐与原始录音

原创无歌词伴奏由 Sound 生成，原始48kHz双声道WAV保存在
[`assets/audio/exercise-original.wav`](../assets/audio/exercise-original.wav)，配套拍点映射在
`assets/audio/exercise-grid.json`，说明见[`assets/audio/README.md`](../assets/audio/README.md)。
运行 `python scripts/align-exercise-music.py` 可确定性重生成
`apps/desktop/public/exercise/groove.wav`（40秒、单声道24kHz，1,920,044字节）。
本轮复跑脚本后WAV与网格JSON的SHA256与入库版本一致。默认配置按动作引用0–10秒、
10–20秒、20–40秒片段；播放速率跟随谱面BPM，呼吸额外使用低通与缓慢增益包络。
Web Audio时钟提前150ms调度动作瞬态，音乐、预拍与动作瞬态共用锚点；静音不停止时钟，
关闭、暂停或切后台停止声音源。静音选择保存在设备本地浏览器设置，未选择时尊重原有全局声音设置。

## 第二轮节奏打磨验证

`scripts/check-exercise-rhythm.cjs` 在 Edge 无头浏览器与隔离夹具中重跑三种玩法：
音频输出RMS非静音且峰值不削波、暂停/后台注入/静音均输出静音、完整收尾记录、
响应丢失后同ID重试不重复、刷新后次数保持、提前结束与换动作不产生记录。
最近一次（左右脚方向图标改动后）结果为3次完成、刷新后3次、中断0、重复0、静音持久化，
结果与截图保存在 `.local-tools/exercise-rhythm/`。后台切换仍为注入
`visibilitychange` 模拟，不是真实系统后台；未做真人听感或Android真机验收。
`pnpm check` 33项测试、Rust workspace 42项测试、Prettier、`cargo fmt`、
Clippy（all-targets、警告视为错误）均通过。
浏览器重载回归先让完整播放后的存储和IPC失败，再恢复存储保留v2待存包，重载页面后使用
原record/origin重试，确认只计一次；结果保存在`exercise-review-reload-result.json`。
该结果与`exercise-review-browser-result.json`均位于`.local-tools/`，属于浏览器桥接夹具验证，
原生归属、事务、数据库重开和同步结论来自上述Rust隔离数据库与真实回环服务测试。
5190夹具支持新增归属接口，旧5189夹具不再作为本轮体验入口；本轮未重新进行完整原生UI现场验收。

旧待存核对失败的收尾修复：面板显示独立的「重试核对旧记录」，无需重载即可重走只读核对及
未知归属隔离流程；请求期间禁用按钮并防重入。失败时保留原记录并锁住新练习，成功后解锁，
不调用完成写入接口。隔离成功但删除原记录失败时，再次隔离会去重，避免重复留存。
复核时在仓库根目录先运行正式前端开发服务（本机5188端口），再执行：

```sh
node scripts/check-exercise-legacy-retry.cjs
```

该脚本使用Edge和独立浏览器上下文内的Tauri桥接夹具，不接触原生存档。实际验证核对IPC失败、
隔离区写入失败、原记录删除失败三类情况，均先确认原记录完整保留且不能开始新练习，再恢复
故障、原地重试、快速重复点击，确认每次只有一个核对请求、隔离仅一份、完成写入零次，最后
能开始新练习。截图为`.local-tools/exercise-legacy-retry-{ipc,quarantine,remove}.png`，
结果为`.local-tools/exercise-legacy-retry-result.json`。本次`pnpm check`仍为30项全部通过，
生产前端构建通过，保留既有包体与Zod注释警告；原生代码未变，未重跑原生UI或Android现场验收。
