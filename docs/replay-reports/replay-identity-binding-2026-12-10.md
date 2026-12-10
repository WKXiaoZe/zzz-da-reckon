STATUS: done
<!-- zc-report
{
  "version": 1,
  "task": "replay-identity-binding",
  "mode": "production",
  "status": "production_ready",
  "files": [
    "scripts/audit-replay-enemy-preset.mjs",
    "scripts/lib/replay-pack-readiness.mjs",
    "scripts/lib/replay-pack-readiness.d.mts",
    "src/composables/replayEnemyPreset.ts",
    "src/composables/runReplayAdapter.ts",
    "src/composables/__tests__/replayEnemyPreset.test.ts",
    "src/scripts/__tests__/replayPackReadiness.test.ts",
    "src/data/trainingDummy.ts"
  ],
  "stopGates": []
}
-->

# Replay 敌人身份绑定本仓 preset（2026-12-10）

起点 `c0fc9bfc`；按 depth-2 约定**不 commit**。没有修改上游包、`public/static/*.json`、冻结基线、`calculator-replay/1` 字段语义或 `assertRunReplayCalculatorReady` 函数。

## A. 一手复核

输入根：`/mnt/f/zzz_upgrade/_reverse_engineering/_scratch/upstream-replay-packs/readiness-all/replay-upstream-351`。

- 27 包、49,115 hits；27/27 的 `EnemyConfig.initialHp=3347324928`、`stunValue=17582.7`。config/replay 两侧的 `monsterId/phaseId/zoneKey/version` 非空计数均为 0。
- 目标标签：Newborn Dead End Butcher 45,587 hits、`enemy (main)` 3,214、匿名指针 227、其余角色/邦布名 87。lead 的三分类漏了 `enemy (main)`，但“没有可绑定真实 Boss 的身份键”结论不变。
- 只读 preset 快照 SHA-256 `d48671c10c2814ab3a5bf69453dfbe0607e7552f78051d167a11e470f39c6fb0`：24 Boss / **57 phaseViews** / 179 phases。Boss 顶层 hp/level/anomalyCoeff/bossAnomalyCoeff/bossStunGift/stunCountLock 均 0/24；stunVuln/shieldCount/energyShield/bodySize 24/24；invincibleTime 12/24。phase 内 hp/level/stunValue 均 179/179。
- 30042 魇缚者·叶释渊当前为 **14 phases**：level 70 为 14/14，defenseExact=952.8000000000001 为 14/14；stunValue=17585.05 为 **11/14**，另 3 个为 21981.31；hp=197396990 为 **4/14**。monster.stunVuln=2、shieldCount=1、energyShield=0、invincibleTime=24、bodySize=small 均有值。
- 因而三条事实的方向成立，但 lead 的 50 phaseViews、11 phases、HP 分布不是这个快照的读数；这里以以上哈希快照为准。

## B. 裁决：这是身份绑定 + preset 查表，不是补 0

成立，边界已机器化：

1. `initialHp` 与 `stunValue` 必须同时命中木桩；config/replay 冲突则不绑定。指纹本身若是 external/modeled/unknown 声明，也不能证明身份。DERIVABLE/UPSTREAM_DIRECT 是上游战斗证据命名，与“接受 external 声明”不同。
2. 只补裸 null 或 unknown null；已有 observed/derived/modeled、非空 external 和其它非空值一律保留。modeled null 不由 preset 偷换，原 `rejectOnModeled` 继续整体拒绝。
3. 填充值只读 `TRAINING_DUMMY_VALUES` / `TRAINING_DUMMY_BOSS`。木桩 `defaults.stunGiftRatio=0` 现在显式声明，所以 `bossStunGift=0` 是有来源的真值，不是未知补零；preset 缺值则跳过并交给原 assert 拒绝。
4. `stunCountLock=-1` 是计算器“不锁失衡次数”的执行选项，单列审计，**不冒充 Boss preset 或采集字段**。
5. non-dummy、匿名指针、只有显示名的真实 Boss 均不按名字猜；没有身份就不写任何值。
6. 适配在内存副本进行。诊断包装沿用既有 `source=external` 类型，但 `assumption` 和报告 `valueSource=internal-preset` 明确指向本仓 preset；不是消费上游 external 值。

## C. 实现与实测

- 新增 `src/composables/replayEnemyPreset.ts#bindRunReplayEnemyPreset`，由 `runReplayAdapter.ts` 重导出；readiness 在原 adapt 前绑定，随后仍走原 adapt + 原 assert。该文件 diff 只有 3 行 re-export，assert 函数未改。
- readiness JSON 每包新增 `enemyPresetBinding`：身份、双指纹、`valueSource`、`filledPaths`、`resolvedBlocks`，可审计“为什么 complete”。
- 木桩 preset 显式补 `stunGiftRatio: 0`；异常抗性 preset 表消去的是 `anomalyBase=unavailable` 未知块，不覆盖观测块。
- 新增只读复现脚本 `scripts/audit-replay-enemy-preset.mjs`，逐值对拍 preset 并检查非空原值保留。

最终 readiness：

```text
packCount=27
strictStage={ complete: 27 }
bindingStatus={ bound: 27 }
valueSource={ internal-preset: 27 }
strictError=null: 27/27
filledPathsTotal=753
readiness JSON SHA-256=864cf1c89c687f96359316dc6acf5a67923d567dde288021206befdaba9a0e03
```

逐值审计：

```text
packCount=27 complete=27
valueAssertions=753 = presetValueAssertions 726 + calculatorPolicyAssertions 27
preservedAssertions=219
mismatches=0 preservedMismatches=0 originalMutations=0
resolvedBlocks=enemy.anomalyBase: 27/27
```

触达测试：

```bash
npm run test:scope -- src/composables/__tests__/replayEnemyPreset.test.ts src/scripts/__tests__/replayPackReadiness.test.ts src/data/__tests__/trainingDummyBoss.test.ts src/stores/__tests__/trainingDummyDefault.test.ts
# Test Files 4 passed (4)；Tests 34 passed (34)
```

原 `runReplayAdapter.test.ts` 为 41 passed / 5 failed；干净 HEAD `c0fc9bfc` 也为同 5 个 Secilia EX `stun 20/40` 断言失败，非本线增量。readiness 已知停止门当前与干净 HEAD 均为 29 passed / 4 failed（B41/X51.B41 既有 `event outside battle bounds`）；两包在本新路径均 `binding=unmatched`，没有被 preset 放行。

`zc done --mode production` 在 verifier 前置阶段被既有 `b32-b35-1391019-before` candidate 与旧 `replay-pack-readiness` 证据 marker 拒绝，未执行 verifier；没有改这些历史报告。上面的 34/34 是直接运行同一 scope 命令的实测结果。

复现：

```bash
node scripts/replay-pack-readiness.mjs --root /mnt/f/zzz_upgrade/_reverse_engineering/_scratch/upstream-replay-packs/readiness-all --json
node scripts/audit-replay-enemy-preset.mjs --root /mnt/f/zzz_upgrade/_reverse_engineering/_scratch/upstream-replay-packs/readiness-all/replay-upstream-351
```

## 下一步

真实 Boss 等上游可选身份字段 `monsterId / phaseId / zoneKey / version`；至少一个可靠锚点后再做显式映射，不从指针或显示名联想。回执见 `docs/proposals/recon-replay-identity-2026-12-10.md`。
