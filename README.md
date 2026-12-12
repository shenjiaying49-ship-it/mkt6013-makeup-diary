# 我的妆容日记

MKT6013 Project 2 · 完美日记已购会员 3D 妆容台。三屏原型使用组员在 Tripo 制作的红帽角色，包含可编辑的 Blender 妆效、赤狐眼影盘和仿生膜精华口红演示模型。

![这版娃娃的试妆渲染](娃娃脸_试妆预览.png)

## 在本机打开

使用 Node.js 22.5 或更新版本。在仓库根目录运行以下命令，然后打开 <http://127.0.0.1:8764>。Windows 也可运行「启动演示.bat」。

~~~sh
npm start
~~~

首次启动会自动建库并写入模拟订单。会员可开盖试两款眼影盘、仿生膜精华口红和双颊腮红盘，再切换原有发型或侧边卷发。保存时会记录眼、唇、颊色号和发型，历史妆容可以重开，结果可下载为 PNG。柔棕眼影盘、双色腮红和发型试搭是课堂演示内容。

也可直接打开 [三屏交互草图.html](三屏交互草图.html) 离线换妆和下载妆容卡。需要演示会员、订单解锁、推荐和历史妆容时使用本地服务。

| 演示会员 | 可用色号 |
|---|---|
| A · demo-a | 赤狐盘、柔棕盘、双颊腮红盘的色号，以及口红 701、703 |
| B · demo-b | 口红 702 |
| 空柜 · demo-c | 当前没有解锁色号 |

在顶部切换演示会员，页面会重新读取该会员的柜台和历史妆容。场景搭配、生日权益和历史记录位于工作台下方。

## 5 分钟课堂演示

| 时间 | 操作 |
|---|---|
| 0:00–0:40 | 进入棉花娃娃试妆流程。选演示会员 A，查看已解锁色号。 |
| 0:40–2:10 | 开两款眼影盘，叠加口红、腮红和卷发。设一套为对照，直到切换另一套后并排查看。日光与暖光可切换。 |
| 2:10–3:05 | 打开「会员搭配 Agent」，选择场景并查看来自已购柜台的推荐。保存过同场景妆容的会员可以获得历史偏好辅助。 |
| 3:05–4:00 | 保存妆容，查看记录的色系偏好。回到工作台，从历史重开并验证四项搭配。 |
| 4:00–5:00 | 查看生日月、示例消费门槛、邮费与申领次数，再下载妆容卡。会员 B 可演示退款、待付款与未购的锁定。 |

样照用于本地人工参考。光线按钮切换 3D 预览打光。用户旅程中规划的自动肤色校准、小程序回流与实物履约列为后续试点。本地服务用规则判断和模拟订单演示推荐及资格。

### 接口

| 接口 | 说明 |
|---|---|
| `POST /api/demo-session` | 选择演示会员，写入 HttpOnly 会话 Cookie |
| `GET /api/cabinet` | 当前会员的目录、每个色号的 locked / unlockState / hint |
| `POST /api/looks` | 保存妆容；`clientSaveId` 幂等，锁定色号 409，空妆容也允许 |
| `GET /api/looks` | 当前会员的历史妆容（刷新后可重开） |
| `GET /api/looks/:lookId` | 读取单份妆容；跨会员返回 404 |
| `GET /api/benefits` | 生日权益：eligible / not_eligible / missing_info |
| `POST /api/recommendations` | 按场景、已购和该会员的历史搭配推荐眼影、口红与腮红 |

### 验收

~~~sh
npm test
~~~

`server/test/acceptance.mjs` 会自动起一个临时服务，覆盖 A/B/空柜、退款与取消锁定、待付款、无权色号、跨会员隔离、重复提交、空妆容、生日权益三种状态和推荐接口，也覆盖柔棕盘、腮红、卷发保存与重开。

数据与接口细节见 [ARCHITECTURE.md](docs/ARCHITECTURE.md)、[PRD.md](docs/PRD.md)。

## 修改后重新构建

使用 Node.js 22.5 或更新版本。在仓库根目录运行以下两条命令。

~~~sh
npm --prefix prototype-src ci
npm --prefix prototype-src run build
~~~

界面和换妆状态在 [view.html](prototype-src/view.html) 与 [app.js](prototype-src/app.js)，产品取景与动画在 [product-view.js](prototype-src/product-view.js)。角色的配色和妆效在 [角色 Blender 源文件](娃娃脸_草模.blend)，修改后导出 [角色 GLB](娃娃脸_网页.glb)。编辑 [彩妆 Blender 源文件](assets/cosmetics.blend) 后导出 [彩妆 GLB](assets/cosmetics.glb)，导出时勾选 Animations 并使用 Actions 模式。运行构建后，根目录的三屏 HTML 会同步更新。

构建完成后用 `npm start` 验收服务和页面。

## 分工与交接

| 负责 | 工作 | 交付与验收 |
|---|---|---|
| **5 · 建模** | 在可编辑草模上完善人物、赤狐盘和口红造型，细化眼影与唇妆范围、包装、材质和铰链。 | 交 Blender 源文件、网页 GLB 和妆效对比图。头模左右各转约 30°，眼唇妆贴合、互不染色。盘盖可开合、口红盖可拔出，色格与色号对得上。 |
| **6 · 前端** | 在现有三屏上打磨拖动头像、产品弹出、开盖、点色、即时妆效、分享卡与手机布局，接上会员解锁和保存接口。 | 在桌面和手机宽度走通三屏，开盖后点 FUR 或 FOX TAIL 能改变眼妆，切换口红保持眼妆，妆容卡列出实际所用产品。 |
| **7 · 订单、保存与验收** | 做演示订单、按商品或色号解锁、数据接口、妆容持久化与偏好记录。接前端联调，跑两个会员和异常用例，录演示视频。 | A 解锁两款眼影盘、腮红盘及 701、703，B 只解锁 702。未购或全退色号不能应用，保存后可重开，重试同一次保存只记一次。 |

建模与前端共用 [模型与动画约定](docs/DESIGN.md#化妆品-3d-模型交接)。改动部件名、原点、动画名或颜色映射时，在 PR 里说明对应改动。

## 提交 PR

1. 有原仓库写权限，直接克隆原仓库。使用 Fork 时，先点右上角 **Fork** 并克隆自己的副本。已有副本可点 **Sync fork → Update branch** 同步。
2. 从最新 `main` 开分支，比如 `feat/modeling`、`feat/frontend` 或 `feat/member-looks`。
   ~~~sh
   git switch main
   git pull --ff-only
   git switch -c feat/modeling
   ~~~
3. 改完后构建并检查页面。用 `git status` 查看改动，用 `git add 文件名` 暂存和任务相关的文件。改模型一并提交 BLEND 和 GLB，改页面提交源码和构建后的 HTML。
   ~~~sh
   git commit -m "完善赤狐盘和眼影遮罩"
   git push -u origin feat/modeling
   ~~~
4. 在 GitHub 点 **Compare & pull request**。目标仓库选 `shenjiaying49-ship-it/mkt6013-makeup-diary`，`base` 选 `main`，`compare` 选你推送的分支。走 Fork 时点 **compare across forks**，`head fork` 选自己的副本。填写改动、验收步骤和截图，点 **Create pull request**。

不同 PR 同时修改了生成的三屏 HTML 时，先合入源文件，再重新构建 HTML 解决冲突。组员把 PR 链接发到群里讨论。

## 设计与规格

- [PRD 与三人验收](docs/PRD.md)
- [三屏交互、建模与材质约定](docs/DESIGN.md)
- [系统架构与接口](docs/ARCHITECTURE.md)
- [Three.js 许可证](third-party/three-LICENSE.txt)

## 参考项目

- 产品选择和当前妆容反馈参考 [GlamTalk 3D](https://github.com/marketing6415-ux/glamtalk-3d) 的使用流程。
- 眼影与唇妆分区、边缘渐隐参考 [PerfectShow](https://github.com/KAlO2/PerfectShow) 的遮罩方法。
- Blender 动画的 GLB 加载和播放参考 [Three.js r180 官方示例](https://github.com/mrdoob/three.js/blob/r180/examples/webgl_animation_keyframes.html#L82-L94)。
