# 引擎线：全库命座可观察效果审计设计（2026-12-04）

## 目标与价值

既有 `allAgentsSweep` 的六步非降门只能发现“升级后伤害下降”，看不见某一级完全没接入。下一层判据是**观测式门**：每个 implemented* 命座级别必须在实际引擎帧里至少观察到面板字段、资源指标、执行分解、伤害四类之一发生变化。先交全库 candidate 审计；offender 未分类前不改生产硬门。

## 1. 先读哪些文件

- `/home/kaua/projects/zzz-calculator/src/composables/cinemaUplift.ts` 第 911–1025 行：`changedFields` 是实际面板数值差分，`metrics` 是同帧资源账，`computeCinemaBreakdown` 是执行/资源/属性反事实分解。
- `/home/kaua/projects/zzz-calculator/src/composables/cinemaUpliftBreakdown.ts`：`diffPanels` / `computeCinemaBreakdown` / `formulaRoleOf` 的唯一实现，审计不得另写一套三态。
- `/home/kaua/projects/zzz-calculator/src/composables/__tests__/cinemaUplift.test.ts` 第 44–51、87–140 行：独立场景调用与三角色死数据判据。
- `/home/kaua/projects/zzz-calculator/src/composables/__tests__/allAgentsSweep.test.ts`：66 角色目录来源与 implemented* 状态读取。
- `/home/kaua/projects/zzz-calculator/scripts/lib/zc-report-gates.mjs` 头注释：candidate / promotion_blocked 报告协议。

## 2. 硬约束

- 只新增 `src/composables/__tests__/cinemaUpliftAllAgentsAudit.test.ts` 与自有报告，不改 `cinemaUplift.ts`、生产机制、角色状态表、豁免表、测试基线或任何他人 WIP。
- 每个角色用 `setupHarness([{ agentId, cinemaLevel: 0 }])` 建独立场景；取 C0 收敛失衡数，经 `withAnalysisScenario` 调 `analyzeCinemaUplift`，`slots:[0]`、`maxLevel:6`、`frontier:false`、`freeform:true`、`attributeFastPath:false`。强制完整轴，避免静态快路单独制造假绿。
- 只复用分析器已有的 `warn/changedFields/metrics/breakdown/gainPct/continuous` 实测结果；不得根据 spec 文案推测“应该生效”，也不得另造面板/资源/执行公式。**`collectCinemaMetrics` 不含 `specResources`，固定资源指标为零不等于资源无变化。扩展使用独立 `entry.specResourceChanges` 逐字段差分（max/initial/gains/total/remaining/spend），只参与资源生效判定，不把58个资源塞进页面7栏。全库普查：36角色、58资源（46 resource+12 state_machine）、135条gain、18个唯一countField、8个唯一valueField，旧7键直接覆盖0。**
- 对 66 角色必须得到 396 个逐级条目，implemented* 目标 389 条；缺角色、缺级、非有限读数属于审计自身失败。
- candidate 只负责完整采样并列出 `warn=unimplemented`；即使 offender>0，覆盖完整性断言也必须绿。offender 清单含 agentId、级别、gainPct、continuous、资源最大 delta、breakdown.tier、changedFields、ult delta。
- **豁免设计暂不落地**：后续若确需登记，粒度必须是 角色×级×具体字段集合，理由可证伪并带夹具；禁止“纯属性级”整类豁免、禁止角色级或整级豁免。默认单角色场景未触发与真死数据必须分列。
- 不跑全量四环，不碰 `scripts/test-ring*`、`test-durations.json`，不 commit 生产硬门；当前派工池满，由总工会话本地执行。

## 3. 验收命令与期望输出

1. `npm run test:scope -- src/composables/__tests__/cinemaUpliftAllAgentsAudit.test.ts`：期望 Test Files 1 passed、全部测试 passed；输出 agents=66、entries=396、implemented=389、missing=0 与 offender 数/明细。
2. 同命令第二次运行：agents/entries/implemented/offender 清单一致，证明审计可复现。
3. `npx vue-tsc -b`：本候选文件新增 error TS=0，记录共享工作区与干净 HEAD 总数。
4. `git diff --check -- src/composables/__tests__/cinemaUpliftAllAgentsAudit.test.ts docs/proposals/engine-cinema-observability-2026-12-04.md`：exit 0。
5. candidate 报告第一行 STATUS: done；元数据 mode=candidate。offender=0 才可考虑 candidate_ready；offender>0 则 promotion_blocked，并登记 blocked stopGate，不能写 production_ready。
6. 入口档位：全库审计不挂默认提交前路径；日常 `test:scope` 只跑触达文件，全库留在用户明确要求的 full/verify 或显式审计入口。原样晋升约30s，定向夹具预计35–55s，禁止无差别扩成66×级×多夹具。
7. 定向夹具一条只判一个 agentId×级别：每条写清让何条件成立、条件不成立时哪个读数为零、本次实际非零通道。汇总分别以 `offenders`（默认场景）、`targetedResolved`（同键实测闭合）、`remainingAfterTargeted` 输出，禁止一个夹具批量抵扣多条。
8. I声明必须钉到角色×级×字段集合，reason写“该资源在…下不可能影响伤害，因为…”，falsifiedIf写“若出现…则本声明被证伪”。写不出反例就退U；实现通道缺席不是I。汇总强制 targeted+I+U=默认offenders，remainingAfterDeclarations>0不得晋升。

## 4. 报告必须包含什么

- 双跑 Test Files/Tests/Duration，66/396/389 覆盖数与缺失数；完整 offender 表及每个条目的实际观测证据。
- 对 offender 只作代码事实分类：默认场景未触发、纯资源未跨伤害阈值但已有资源移动（理论上不应是 offender）、面板/执行/伤害全无变化；不确定的保留 unclassified，不猜游戏语义。
- 是否建议晋升生产硬门；若否，精确列出停止门与下一批所需夹具/字段集合。登记建议必须满足角色×级×字段集合与可证伪理由。
- 类型错误归属、diff check、实际文件清单、提交 hash、租约释放数；最后回复仍只给四行。
