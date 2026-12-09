STATUS: done
<!-- zc-report
{"version":1,"task":"upstream-351-readiness-all-refresh","mode":"production","status":"production_ready","files":[],"stopGates":[]}
-->
# 上游 3.5.1 readiness-all 刷新复核（2026-12-09）

## 范围与复现

- 只读数据根：`/mnt/f/zzz_upgrade/_reverse_engineering/_scratch/upstream-replay-packs/readiness-all`。
- 完整真实输出：`docs/replay-reports/upstream-351-readiness-all-2026-12-09.json`，SHA-256 `5de1e5a331ab858653b7e21281d4179c4886f631a40d2c469bf1e12df35a22a9`。
- 最终落盘命令前后 HEAD 均为 `be005648`，exit 0、stderr 空：

```bash
node scripts/replay-pack-readiness.mjs --root /mnt/f/zzz_upgrade/_reverse_engineering/_scratch/upstream-replay-packs/readiness-all --json
```

## 实测汇总

| 指标 | 本轮实测 |
|---|---:|
| packCount | 27 |
| adapt 阶段停止 | 0 |
| assert 阶段停止 | 27 |
| readErrors | 0 |
| 不同 strict 拒绝路径 | 24 |
| `enemy.kind` 拒绝 | 0 |
| `enemy.initialHp` / `enemy.finalHp` 拒绝 | 0 / 0 |
| `enemy.defense` 拒绝包数 | 15 |

这里的 `adapt=0 / assert=27` 是按 `strictStage` 统计：27 包均已通过 adapt，随后全部停在完整计算器 assert；不是适配器读取失败。

### 24 类拒绝路径及出现包数

| 路径 | 包数 | 路径 | 包数 |
|---|---:|---|---:|
| `enemy.hp` | 27 | `enemy.level` | 27 |
| `enemy.stunVuln` | 27 | `enemy.anomalyCoeff` | 27 |
| `enemy.bossAnomalyCoeff` | 27 | `enemy.bossStunGift` | 27 |
| `enemy.shieldCount` | 27 | `enemy.energyShield` | 27 |
| `enemy.invincibleTime` | 27 | `enemy.stunCountLock` | 27 |
| `enemy.bodySize` | 27 | `enemy.defense` | 15 |
| `enemy.damageResistances.physical` | 6 | `enemy.damageResistances.fire` | 18 |
| `enemy.damageResistances.ice` | 21 | `enemy.damageResistances.electric` | 19 |
| `enemy.damageResistances.ether` | 14 | `enemy.damageResistances.wind` | 12 |
| `enemy.stunResistances.physical` | 27 | `enemy.stunResistances.fire` | 27 |
| `enemy.stunResistances.ice` | 27 | `enemy.stunResistances.electric` | 27 |
| `enemy.stunResistances.ether` | 27 | `enemy.stunResistances.wind` | 27 |

## 与 3.5.1 源包逐位对拍

独立读取 `3.5.1/<run>/calculator-{config,replay}.json` 与 `readiness-all/replay-upstream-351/<run>/pack/` 对应文件并计算 SHA-256：

| 指标 | 实测 |
|---|---:|
| 源包场次数 | 27 |
| 对拍文件 | 54 |
| SHA-256 相同 / 不同 | 54 / 0 |
| 缺失 | 0 |
| 同 inode | 0 |

readiness 文件 mtime 范围为 2026-12-09 12:44:21.101–12:44:57.242（Asia/Shanghai）。因此旧树 config 27/27 不同的历史判断不再适用于当前刷新树；上批最终 strict 结论仍成立。

## A 路径决策与停止边界

**做 A「诊断对账」，不做完整计算放行。**理由是逐行观测可以在缺失静态 EnemyConfig 的情况下独立否证防御/抗性等乘区公式；缺测行可按恒等式所需字段显式剔除并计数，不需要伪造敌人标量。15 个 `enemy.defense=null` 包不能用 config 默认值补齐，未打到的元素也不能由其他元素推导。

本批诊断不调用完整 store 导入、不放宽 assert、不改 `calculator-replay/1` 字段语义。**诊断 ≠ 完整放行。**独立 per-hit evaluator 属于另一批工作；若后续实施，必须单独提交并另发代码 hash。
