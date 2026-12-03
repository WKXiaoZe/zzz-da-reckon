STATUS: blocked

# backlog#31：replay core 被动/核心技等级核查（B）

## 结论

选择 **B：精确 blocked，不接生产**。当前 B16 真实队伍为 **1611（克拉蕾）/ 1621（琉音）/ 1211（丽娜）**，replay 三角色均提供 `skillLevelsByType.core=7`，但公开 catalog 没有对应的多档核心技/核心被动数据，公开引擎也没有显式 core 等级输入消费者。没有修改生产代码，没有把 core=7 写死，也没有套用 damage/daze 线性系数。

## 缺表与执行消费者证据

| 核查点 | 实测证据 |
| --- | --- |
| `public/static/catalog.json → agents[1611/1621/1211].coreSkill` | 三者 `defaultLevel="max"`，但 **`levels=[]`** |
| 全库同字段 | Node 直读静态 catalog：**66 个角色中 `coreSkill.levels.length>0` 的角色为 0** |
| `agentSkills[1611/1621/1211].categories` | 仅 basic / dodge / special / chain / assist（顺序不影响结论），**没有 core 分类或其 levelRange** |
| `agents[1611/1621/1211].combatBuffs.corePassive` | 三者当前均为 **null**，连单值效果对象也没有 |
| `src/core/buff.ts#collectAgentBuffs` | 只读 `agent.coreSkill.levels[last].stats`；levels 为空时 maxLevel 为 undefined、零效果。函数仅收 `(agent, cinemaLevel)`，没有 core 等级参数 |
| `src/composables/runReplayAdapter.ts#deriveRunReplayPanels` | `calcPanel` 选项只有 cinema / wEngine / potential 等，未传 core 等级 |
| adapter 快照路径 | `adaptRunReplay` 复制 `skillLevelsByType`，`applyRunReplayToConfigStore` 写入 store；core 仍只产生三条 inputGaps，没有后续引擎消费者 |

因此，现有 `coreSkill.levels` “最高档基础属性”分支即便未来获得数据，也只能证明核心技基础属性档；核心被动自定义机制仍需各自真实多档效果数据，不能从 damage/daze 表或该基础属性档反推。

**CORE_MULTILEVEL_BLOCKED B16=1611,1621,1211 levels=0,0,0**

## 公开引擎零 delta 与幂等

新增回归测试使用当前 `runReplayAdapter.test.ts` 的真实 B16 夹具，依次比较：无显式等级 → 仅 `{ core: 7 }` → 再次 `{ core: 7 }` → 仅 `{ core: 1 }`。

| 项目 | 实测 |
| --- | ---: |
| B16 teamTotalDamage | 126263548.03624795 |
| damagePoolRows | 24 |
| 无显式等级 → core=7 的旧路径 delta | 0 |
| core=7 → core=1 的总伤 delta | 0 |
| core=7 双跑 | inputGaps、总伤、24 行伤害、全部执行行倍率/次数/skillLevel 逐字段一致 |
| core=7 inputGaps | 3 条，分别绑定 1611#slot0 / 1621#slot1 / 1211#slot2 |

**B16 legacyDelta=0 core1vs7Delta=0 rows=24**

“core=1/7 相同”在这里是**无数据、无消费者的 blocked 证据**，不是宣称游戏内核心技等级没有作用。

## 验证

触达命令（连续两轮）：

```bash
npm run test:scope -- src/composables/__tests__/runReplayAdapter.test.ts src/core/__tests__/skillLevel.test.ts src/core/__tests__/cc337SingleSource.test.ts src/core/__tests__/remielleSourcePhase.test.ts src/mechanics/__tests__/skillLevelCustomDaze.test.ts src/composables/__tests__/axisTableDirectCc393.test.ts
```

第一轮尾部：

```text
Test Files  6 passed (6)
Tests       47 passed (47)
Duration    9.40s
```

第二轮尾部：

```text
Test Files  6 passed (6)
Tests       47 passed (47)
Duration    9.38s
```

`npx vue-tsc -b` **退出 0，无 error TS**；`git diff --check` 通过。

## 后续真正可接通的 seam

1. 先由可信原文/数据导入提供 `agents[].coreSkill.levels[]` 的真实逐档 stats，或提供带等级索引的核心被动效果表；不得手填 core=7 的单值。
2. 若数据进入 `coreSkill.levels`，再把显式 core 等级经公开 panel 配置传到 `collectAllBuffs → collectAgentBuffs`，按档选择 stats；未显式提供时保持既有默认路径。
3. 自定义核心被动效果必须在对应模块/公开 buff 消费点另行取得同档效果证据，不能复用 damage/daze 线性系数。

## 未做项

- A 生产效果未接通，原因是上述公开多档数据与输入消费者同时缺失；未修改 runReplayAdapter、core/buff 或 catalog 生产数据。
- 未改 single-hit/direct-row/convergence/已完成 axis 路径/energy/coverage；未改 damage/daze 系数。
- 既有 truncationCountDeduction④ 两红未修、未改判据。
- 未跑全量/curve，未 commit/push，未再派代理。
