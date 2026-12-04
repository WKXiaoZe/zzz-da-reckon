STATUS: blocked
<!-- zc-report
{
  "version": 1,
  "task": "blocked-unblock-line-2026-12-04",
  "mode": "production",
  "status": "promotion_blocked",
  "files": [],
  "stopGates": [
    {
      "id": "curve-heavy-timeouts",
      "state": "blocked",
      "reason": "曲线候选仍有 AltAxes 2、LimitPoint 1、Scenes 1 共4条 heavy timeout；需等测量线后干净低并发复跑。",
      "evidence": [".claude/reports/curve-chart-worker-2026-12-04.md"],
      "marker": ""
    }
  ]
}
-->
# 三处 blocked 排查与解除线（2026-12-04）

本线车道=d88776b5；排查基线=a672ab87。结论：橘福福类型阻塞与真实 hit/contact 实现已由其他线解决，本线没有生产源码改动；real-hit 游戏语义门已由用户关闭，仍 blocked 的只剩曲线 heavy 晋升证据门。

## 1. 橘福福 observed awe：原阻塞已自然解除

- 原卡点：src/types/resource/config.ts 由 57cb1b82 持租约，旧独立 worktree 缺 JufufuObservedAweConfig 与 CharacterOperationConfig.jufufuObservedAwe，无法完成类型闭环。
- 活性核查：22:09 时 zc lanes 仍有 57cb1b82 的有效租约；src/core/resource/rowBuild.ts mtime=22:08:40，src/types/resource/config.ts mtime=21:50:39，不能按已停止处理，更不能抢租约。
- 谁解决了：57cb1b82 已在主树 src/types/resource/config.ts:105 声明 JufufuObservedAweConfig，并在 :134 接入 CharacterOperationConfig.jufufuObservedAwe；4c1f364c 持租约的 store/helper/specPanelBuffs/jufufu.test 也已在主树出现对应集成。
- 因此不再需要把 DTO 就近声明到 jufufu 模块的绕行方案。旧 worktree /tmp/zc-jufufu-observed-integration-e71f76e6 仍有 4 个未提交文件，本线未复制、未改写、未提交，避免与 57cb1b82 / 4c1f364c 重复。
- 还差什么 / 下一步：由 57cb1b82 与 4c1f364c 各自完成触达测试、vue-tsc 对拍和显式路径提交；本线到此退出，无技术阻塞遗留。

## 2. 真实 hit/contact 时钟：不是只预测，代码已落盘

- 本线实测：git show --stat 39210b68f808972044ac066bf7440f31c8a03bfa = 8 文件、+342/-13；git merge-base --is-ancestor 39210b68 HEAD 退出码 0，提交时间 2026-12-04T18:33:48+08:00。
- 已实现：稳定 moveId / ExSummonUpgrade 分类、真实 hit 事件、Lucia 12 秒触发窗口、橘福福旋转 hit 时间轴及真实字段夹具。B35=9 次追加/3 次升级/79 个旋转 hit，B32=11 次追加/1 次升级/70 个旋转 hit。
- 原报告实测（本线未重复跑重测试）：43/43 触达测试绿，自有 3 文件 18 测试绿；三旧红数值逐字未改。
- 游戏语义门已由用户关闭：该队伍童谣已可轻松100%覆盖，刷新不改变数值，且无附伤/无额外事件。生产 runReplayAdapter 接入在原报告的并行 WIP 中，不包含于 39210b68。

### 已向用户确认的一句

**卢西娅·艾洛温(1451) 在没有发生随想→合唱的招式升级、也不是[追加攻击]时，自然打出的强化特殊技/连携技/终结技/支援突击[合唱]，是否也会刷新[巡梦童谣]的 12 秒持续时间（F 级 20% 增伤）？**

- 支持不会刷新的直接证据：核心被动原文只写【卢西娅发动招式升级或[追加攻击]时，会为全队角色施加[巡梦童谣]】，没有写【任意[合唱]】。
- 支持需要确认、不能直接判不会的反方证据：仓库其他合唱效果存在按上位【发动[合唱]时】触发的口径（例如破暗），而 B32/B35 raw 对这些自然合唱没有可关联 cast / ExSummonUpgrade，只有 hit，无法证明游戏内部是否把它们算作招式升级。

用户裁决：这个问题无数值意义；覆盖已可轻松达到100%，童谣刷新无附伤、无额外事件，不参与伤害计算，不再为此判定或新增机制。

@fact 童谣·刷新 口径: 覆盖率已满时刷新不改变数值；童谣刷新无附伤/无额外事件，不参与伤害计算 | 据 用户@2026-12-04 | 信 确认

刷新数值审计：生产伤害计算没有童谣刷新消费者，当前数值影响=0；但生产源码存在未接入数值的 DreamSong 时间轴/helper（triggerEvents.ts:107,114；luciaDreamSongTimeline.ts:27-51），两个 bonus 查询仅测试调用，solveTeam.ts 只附诊断结果。未发现童谣刷新附伤代码，无需拆除。详见 chief-real-hit-contact-clock-2026-12-04.md。

下一步给谁：real-hit 报告已改 STATUS: done；生产 adapter 线另行收尾，本线不再处理自然合唱刷新。

## 3. 曲线图表候选：仍是 promotion_blocked，静态证据不足以晋升

- 本线实测：5650b771 已是 HEAD 祖先，11 文件、+2227/-2123；纯图表模块和重测试拆分已经保存。
- 原报告实测（本线未重跑）：difficultyCurveChart.test.ts 32/32，外部墙钟 3.84s；原 61 条测试标题与 308 个 expect 行守恒，曲线族 84→84。
- 未通过的 stopGate=curve-heavy-timeouts，其 evidence=[]、marker 为空；AltAxes 2 条、LimitPoint 1 条、Scenes 1 条仍为既有 300/600s timeout。原结果是 57 通过 + 4 timeout，且共享 HEAD 在测试期间推进，不足以当作干净 HEAD 晋升证据。
- 本线受硬约束不碰 src/composables/difficultyCurve*，也不与 71f6e8b7 的 6 小时测量并行起重度测试。因此没有补造 evidence/marker，不把 blocked 改成 done。
- 还差什么 / 下一步：必须在干净 worktree 低并发取得这 4 条的复跑证据才能晋升。等 71f6e8b7 约 02:50 交出真实秒数后，由曲线总工判断是接受既有超时、继续按单条拆重测试，还是处理引擎性能；不得靠放宽 timeout 或改断言过门。

## 本线产出与验证边界

- 仅写本诊断报告；未改生产源码、未改测试、未跑全量 verify/check:full、未触碰三条禁改租约线。
- 可复现验证命令：git merge-base --is-ancestor 39210b68 HEAD、git merge-base --is-ancestor 5650b771 HEAD 均为 0；类型字段由主树 src/types/resource/config.ts:105,134 直接核对。
- 报告级别的绿均明确标为原报告实测，本线没有冒充新跑；本线新增实测是 Git 祖先关系、提交规模、租约和文件 mtime。
