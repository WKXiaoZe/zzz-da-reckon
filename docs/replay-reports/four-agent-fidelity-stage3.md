# 四人拟真第三阶段：面板真实 EX 命中窗口

## 范围与结论

本阶段只落地 `sourceHitWindows` 面板契约、按来源槽派发及 1671 的 EX 命中门控。未修改 Trigger、其他角色、全局系数、hit 资格门或 `runReplayAdapter` 及其测试。

隔离验证父提交为 `2147707c`。本阶段的“真实窗口”指钩子消费实际 hit 时点；没有把 cast/起手时间换算或冒充成 hit。真实 B39 仍待 adapter 在独立租约中提供这组记录，本报告不宣称 B39 伤验放行。

## 契约与 unavailable / 空数组

`src/mechanics/types.ts#SourceHitWindow` 至少携带 `sourceSlot`、`moveId`、`lastHitAt`、`currentCombatTime`。`AgentTeamPanelEffectInput.sourceHitWindows` 的三态口径为：

- `undefined`：unavailable，没有可核实的命中资料；1671 保留旧满覆盖，并在代码与档案中明确标为 approximate。
- `[]`：已经取得完整快照且确认没有命中；1671 按零 EX 处理，不能制造满覆盖。
- 非空数组：只按相同来源槽、相同 moveId 及同一战斗时钟的真实命中时刻判定；未来时点与无效数字不产生窗口。

`computePanelPhases` 新增可选第七参数并逐来源槽过滤。已知整队快照中某来源没有记录时，该来源钩子收到的是 `[]`，不会被改写成 `undefined`。旧调用不传第七参数，因此其他面板路径与充分供给近似逐位保留。

## 1671 门控

- EX1（`1671011`）真实命中刷新全队 30 暴伤；自身额外 15 暴伤使用同一门控。窗口判据为 `0 <= currentCombatTime-lastHitAt <= 30`。
- EX1 或 EX2（`1671012`）真实命中刷新额外能力的 25 失衡易伤，判据为同一差值 `<= 40`；EX2 不开启 30 暴伤。额外能力原有门控不变。
- 核心被动全队攻击、供给充分时的资源循环、执行行与轮末反馈均不改。

## 触达验证

~~~text
npm run test:scope -- src/composables/__tests__/seciliaSourceHitWindows.test.ts src/mechanics/__tests__/secilia.test.ts src/mechanics/__tests__/seciliaPipeline.test.ts
Test Files  3 passed (3)
Tests       35 passed (35)
Duration    3.27s
~~~

新增 7 条直接注入/面板派发测试覆盖 unavailable、已知 []、多来源、moveId、未来时点、EX1 的 30 秒边界前后、EX1/EX2 的 40 秒边界前后；旧 Secilia 23 条与真管线 5 条同批通过。首轮新增测试因 `emptyPanel()` 自带 50 暴伤及集成断言读错额外能力目标槽而失败；只修正夹具基准后得到上述结果，未放宽判据。

`npx vue-tsc -b` 在干净父提交与仅含本阶段四个代码/测试路径的隔离候选树中均为 33 个 `error TS`，增量 0。当前共享树另有并行 WIP，直接实测为 1 个外国错误（活跃租约文件 `src/scripts/__tests__/singleHitReconcile.test.ts:232`），不计入本阶段增量。未跑 full/curve/check。

## 保留边界与 hand_back 依赖

- B39 既有结论保持 `eligible=false`、`predictedDamage=null`；本阶段没有重跑或改写逐击资格门，也没有声称伤验通过。
- adapter 及其测试仍有活跃租约 `190d703e-958`。后续由该 owner 将真实 EX1/EX2 hit 记录转成上述契约并调用 `computePanelPhases` 第七参数；cast 记录不能直接填充。
- 1251 与 1311 C6 仍无独立留出；1361 低供给优先级与 1671 两类追加 5s/8s CD 是否共享继续 unresolved。
- `src/mechanics/types.ts` 与 `panelPhases.ts` 的他人 WIP 原样留在共享工作区；隔离提交只含本阶段 hunks。
