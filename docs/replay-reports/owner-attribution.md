# Replay owner 归因摘要

## 报告面与口径

`adaptRunReplay(config, replay)` 新增只读报告字段：

- `observedOwnerRows`：逐项读取 replay 包 `summary.byOwner`，每行只有 `owner / hits / damage`。
- `observedOwnerSummary`：`status / totalDamage / hits / damage`。`totalDamage` 保留 `replay.summary.totalDamage`；`hits` 与 `damage` 分别是 owner 行合计，可与源包独立机器核对。

owner-attributed、raw-attacker、PB-settlement 是并列口径。adapter 不读取 attacker、skill_id 或 PB 归属来补 owner；`unknown` 键原样保留。行内缺值或 null 保留为 null；只要任一行指标未知，对应合计就是 null，不把未知当 0。

旧包没有 `summary.byOwner` 时，`observedOwnerRows=[]`，摘要 `status="unavailable"`，`hits/damage=null`；没有 `summary` 时 `totalDamage` 也为 null。这不是“观测到零伤害”。若旧摘要仅有 `totalDamage`，该原值仍保留，但 owner 状态仍是 unavailable。

## 合成测试

命令：

```bash
npm run test:scope -- src/composables/__tests__/runReplayAdapter.test.ts
```

覆盖旧包无字段、raw attacker 不混写、unknown/null 保留和小数不舍入。实测尾部（2026-12-04，exit 0）：

```text
 ✓ src/composables/__tests__/runReplayAdapter.test.ts (18 tests) 472ms

 Test Files  1 passed (1)
      Tests  18 passed (18)
   Duration  4.52s (transform 3.01s, setup 2.67s, import 1.20s, tests 472ms, environment 1ms)
```

## 真实 B41 对账

实测源包：`.zc/replay-pvy-b41/pack/calculator-replay.json`；独立对照：同目录 `summary.json` 的 `metrics.ownerDamage / hitCount / totalDamage`。

以下探针使用最小 config 加真实 B41 replay，只验收 owner 报告面，不进入引擎，也不改动 bodySize 或交互槽位等既有导入门禁：

```bash
node --input-type=module <<'NODE'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createServer } from 'vite'

const read = path => JSON.parse(readFileSync(path, 'utf8'))
const replay = read('.zc/replay-pvy-b41/pack/calculator-replay.json')
const source = read('.zc/replay-pvy-b41/pack/summary.json')
const config = { format: 'calculator-config/1', EnemyConfig: {}, GlobalBuffRow: [], CharacterConfig: [] }
const server = await createServer({ appType: 'custom', logLevel: 'silent', server: { middlewareMode: true } })
try {
  const { adaptRunReplay } = await server.ssrLoadModule('/src/composables/runReplayAdapter.ts')
  const adapted = adaptRunReplay(config, replay)
  const ownerDamage = Object.fromEntries(adapted.observedOwnerRows.map(row => [row.owner, row.damage]))
  const unknown = adapted.observedOwnerRows.find(row => row.owner === 'unknown')
  const ownerDamageSum = Object.values(ownerDamage).reduce((sum, value) => sum + value, 0)
  assert.deepEqual(ownerDamage, source.metrics.ownerDamage)
  assert.equal(unknown?.hits, 100)
  assert.equal(unknown?.damage, 48082)
  assert.equal(ownerDamageSum, 271269657)
  assert.equal(adapted.observedOwnerSummary.totalDamage, 271269657)
  assert.equal(adapted.observedOwnerSummary.damage, 271269657)
  assert.equal(adapted.observedOwnerSummary.hits, source.metrics.hitCount)
  console.log('B41_OWNER_ROWS ' + JSON.stringify(adapted.observedOwnerRows))
  console.log('B41_OWNER_SUMMARY ' + JSON.stringify(adapted.observedOwnerSummary))
  console.log('B41_OWNER_CHECK ' + JSON.stringify({ ownerDamageSum, sourceTotalDamage: source.metrics.totalDamage, ownerDamageMatches: true }))
} finally {
  await server.close()
}
NODE
```

实测尾部（exit 0）：

```text
B41_OWNER_ROWS [{"owner":"Yuzuha","hits":400,"damage":2381272},{"owner":"Promeia","hits":904,"damage":148730557},{"owner":"unknown","hits":100,"damage":48082},{"owner":"Vivian","hits":1052,"damage":120109746}]
B41_OWNER_SUMMARY {"status":"observed","totalDamage":271269657,"hits":2456,"damage":271269657}
B41_OWNER_CHECK {"ownerDamageSum":271269657,"sourceTotalDamage":271269657,"ownerDamageMatches":true}
```

| owner | hits | damage |
| --- | ---: | ---: |
| Yuzuha | 400 | 2381272 |
| Promeia | 904 | 148730557 |
| unknown | 100 | 48082 |
| Vivian | 1052 | 120109746 |
| 合计 | 2456 | 271269657 |

未做 B41 整包引擎导入：既有 config 的 `bodySize` modeled 拒绝与 `agentId=1541` 交互槽位冲突不属于本报告面，本次未修改或绕过这些生产门禁。
