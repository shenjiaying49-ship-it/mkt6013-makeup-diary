# ARCHITECTURE｜自有代码原型

SDD v0.4 · [产品需求与分工](PRD.md) · [界面与 3D 设计](DESIGN.md)

使用 **Codex 直接编写项目代码**。现有单文件 HTML 可打开两件彩妆模型、手动换妆并生成本地 PNG，源码见 [prototype-src](../prototype-src)。以下 Node.js 接口、SQLite、推荐与订单联动是下一阶段实施合同。

浏览器继续使用 Three.js 和现有三屏。业务逻辑放在 Node.js 服务，使用 SQLite 存模拟订单和妆容。课堂可在一台机器本地运行，渲染与手动换色在浏览器完成。

## 3D 换妆到搭配的调用关系

1. 浏览器加载 tripo-avatar-v1 GLB，并保留 Makeup_Eyes 和 Makeup_Lips 两组材质引用。左右拖动改变角色朝向。第一次选色时显示相应的贴面图层，后续选色更新它的色值，柔边遮罩跟随脸部网格。
2. 手动路径先取得服务发来的已购柜台信息。点已解锁色号，将 shadeId 解析成目录里的演示色值，调用 applyShade(slot, shadeId)。订单判断在服务端。界面负责展示、拦截和重读状态。
3. 推荐路径把用户选择的场景送到项目自己的 recommendations 接口。后端读取当前会员可用色号，把可用商品和色号传给搭配模块。返回眼妆/唇妆 shadeId 和一句理由。
4. 服务端逐项复核推荐结果所属部位、当前所有权和目录版本。浏览器先预览建议；用户点「应用搭配」时复用 applyShade。没有该部位可用色号时返回 null 并沿用当前有效设置。
5. 完成试妆后，用户点「保存妆容」才创建 Look。旋转、开盖、试色和卡片导出不产生记录。

## 目录与已购解锁

以下购买键是课堂模拟 SKU。颜色使用 RGBA 贴图上的 RGB 乘数。目录统一存放，前端展示、推荐、保存均读取同一映射。

| 产品 productId | shadeId | 部位 / 材质 | 示例色值 | 解锁 purchaseKey |
|---|---|---|---|---|
| red-fox | fur | eyes / Makeup_Eyes | #996148 | PD-DEMO-RF13 |
| red-fox | tail | eyes / Makeup_Eyes | #C75B32 | PD-DEMO-RF13 |
| biolip | lip701 | lips / Makeup_Lips | #D58479 | PD-DEMO-LIP-701 |
| biolip | lip702 | lips / Makeup_Lips | #C46A55 | PD-DEMO-LIP-702 |
| biolip | lip703 | lips / Makeup_Lips | #A8463D | PD-DEMO-LIP-703 |

每条订单行记录 memberId、purchaseKey、paid/completed/pending/cancelled/refunded 状态、quantity 和 refundedQuantity。一条 paid 或 completed 的购买行，且 quantity > refundedQuantity，解锁其 purchaseKey 对应的整组色号。全量退款或取消时，从下一次读取起重新锁定。若会员另有同键有效订单行，仍保持解锁。

数据种子 A（demo-a）拥有 PD-DEMO-RF13、PD-DEMO-LIP-701、PD-DEMO-LIP-703。B（demo-b）拥有 PD-DEMO-LIP-702。另备空柜及退货样例，验收时切换账户，确保上一位会员的可用色号与妆容不串号。

## API 契约

| 接口 | 输入 | 结果 |
|---|---|---|
| POST /api/demo-session | 从页面选择 demo-a 或 demo-b | 课堂用临时会话标识。后续请求由服务端会话确定会员。 |
| GET /api/cabinet | 当前会话 | 带 catalogVersion 的商品与各色号，含 shadeId、slot、hex、locked 及提示。 |
| POST /api/recommendations | occasion 为 daily、date、party 之一 | eyesShadeId、lipsShadeId、reason、source、catalogVersion。每槽至多一个色号。 |
| POST /api/looks | clientSaveId、assetVersion、profileId、eyesShadeId、lipsShadeId、occasion 可空 | 生成 lookId、createdAt 和使用商品的展示快照。 |
| GET /api/looks/:lookId | 当前会话及妆容 ID | 返回该会员快照，界面复原脸型、色号和商品名。 |
| GET /api/looks | 当前会话 | 返回该会员保存记录，用于刷新后恢复最近一份。 |
| GET /api/benefits | 当前会话 | eligible、reason、配色参数及「信息不足」状态。业务门槛为组内试验配置。 |

建议成功响应示例：

~~~json
{
  "eyesShadeId": "fur",
  "lipsShadeId": "lip701",
  "reason": "柔棕眼影配柔粉唇，适合日常通勤。",
  "source": "rules",
  "catalogVersion": "demo-1"
}
~~~

实现一个 Planner 接口，入参为场景和经过筛选的目录项，出参为两槽建议与一句理由。先实现可预测的 RulesPlanner 来验证 A/B 和离线演示。若课堂交付需要现场展示模型推理，6 号通过同一接口接入团队已有可用模型，保存实际提示词、输入输出和调用方式。真实模型返回 source=model，规则结果返回 source=rules，界面和演示按真实来源说明。场景标准化并限制输入长度，输出必须符合结构，校验失败或 8 秒超时则用规则结果或显示可手动上妆。空柜直接返回 NO_UNLOCKED_SHADES。每次点「生成搭配」至多发起一次模型请求。用户可以重新请求。

## 妆容如何保存

Look 保存 memberId、客户端生成的 clientSaveId、assetVersion、profileId、可空的 eyesShadeId/lipsShadeId、occasion、createdAt 和展示快照。快照只保存当前妆容的商品 ID、名称、色号与演示颜色。头像选型与颜色是复原的依据。样照只在设备内预览。浏览器用已保存的状态合成 PNG，下载无需上传图片。

新保存请求按当前订单逐个重查色号。色号已锁定时返回 409 SHADE_NOT_OWNED 及具体部位，页面刷新柜台、保留其余可用颜色和编辑状态。未知色号、部位混用或不支持的头像版本返回结构化参数错误。

以 memberId + clientSaveId 建唯一约束。重试同一保存 ID 且内容一致时返回原 lookId。同一个 ID 携带不同内容时返回 409 SAVE_ID_CONFLICT。用户更改妆容后再保存用新 ID。Look 和 CRM 偏好事件在同一事务写入。每个有色妆容一个 LookSaved 事件，涵盖 lookId、会员测试 ID、目录商品、色号、色系和可选场景。空妆容仅写 Look。已存快照可查看。把旧妆容重新用于当前编辑时，按最新柜台规则校验。

## 结构、配置与验证

- 现有原型的三屏结构在 view.html，交互状态在 app.js。product-view.js 通过 AnimationMixer 播放产品 GLB 的 LidOpen 和 CapOff，并将可用色格的点击映射到色号 ID。build.mjs 将头模 GLB、产品 GLB、预览图和 JS 打包成可离线打开的 HTML。
- 后续代码位置：server/session 管模拟会话，server/catalog 管目录和权限，server/recommendations 管建议，server/looks 管保存事务和 CRM，server/benefits 管资格。前端沿用已有场景和素材，可从 app.js 提出对应请求模块。
- 本地配置：MAKEUP_PORT、MAKEUP_DB_PATH、MAKEUP_DEMO_MODE。准备模型接入时使用 MAKEUP_MODEL_ENABLED、MAKEUP_MODEL_ID、MAKEUP_MODEL_API_KEY 和可选 MAKEUP_MODEL_BASE_URL，配置在服务端环境。样例配置用占位值。
- 维护原则：现有三屏可打开、旋转和点色，模型材质名稳定。前端与后端以 shadeId 和 slot 对接，颜色只从目录查，推荐结果重复校验。同一保存请求可以安全重试。
- 串行开发顺序：先柜台和两会员解锁，再接建议，再实现保存和偏好，再接权益并录屏。对应负责人和完成证据见 [PRD](PRD.md)。
- 验证方式：现有稿检查渲染、开盖、色格、转动和 PNG。正式版本额外检查退款锁定、无权色号、推荐超时、刷新恢复、会员隔离和重复提交。现场用 A→B 切换，记录输入、可用商品和持久化记录。保存服务异常时在当前页能重试。
- 课堂运行优先本地和模拟库。GLB 与色号目录按版本保存。重置时用备份种子库恢复模拟数据。公开部署、真实商品接口与会员数据迁移属于后续实施。

[Three.js GLTFLoader 文档](https://threejs.org/docs/pages/GLTFLoader.html) · [Three.js 网页模型格式](https://threejs.org/docs/#api/en/loaders/Loader)
