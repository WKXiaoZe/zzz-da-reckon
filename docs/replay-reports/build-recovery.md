STATUS: done
<!-- zc-report
{
  "version": 1,
  "task": "build-recovery",
  "mode": "production",
  "status": "production_ready",
  "files": [
    ".zc/reconcile/build-recovery/manifest.json",
    ".zc/reconcile/build-recovery/recover.mjs",
    ".zc/reconcile/build-recovery/assert-manifest.mjs",
    ".zc/reconcile/build-recovery/save-probe.py",
    "docs/replay-reports/build-recovery.md",
    ".claude/reports/worker-build-recovery-2026-12-04.md"
  ],
  "stopGates": []
}
-->

# 5 名缺整队 build 角色恢复

## 结论与机器口径

- 5 角色 / 5 场：raw 整队完整 **4**，本任务 **restored=3**，其中 **observed=3**，精确 **blocked=2**。五场 `startingStats` 均有 derived 行、raw hits 均存在，但 `singleHitIdentityPassed=0`。
- `teamAvailable` 只表示预期整队每个 agentId 都有 6 盘 / 24 副词条且标准化验证通过；不等于 restored，也不等于 observed。
- restored 还要求同一个现有 `calculator_replay.loadout.snapshot_evidence` 对完整预期 roster 判为 `bracketed-identical`。`comparable_agent` 逐角色散列只作诊断，不人工晋升 observed。
- 未使用推荐配装、默认 0 build 或复制快照；selected save 的实际 SHA 均等于 raw `buildSource.sha256`。完整 build、副词条展开、前后候选与分类器原文见 [manifest.json](<.zc/reconcile/build-recovery/manifest.json>)。

## 五角色结果表

| 角色 / 场次 | status | raw teamAvailable | observed | buildAlignment | 整队 盘/副词条 | blockedReason |
|---|---|---:|---:|---|---|---|
| 艾莲(1191)<br>2026-12-01/Battle 11 | restored | true | true | bracketed-identical | 1191=6/24；1621=6/24 | — |
| 爱芮(1501)<br>2026-11-30/Battle 8 | restored | true | true | bracketed-identical | 1501=6/24；1491=6/24；1511=6/24 | — |
| 希希芙(1521)<br>2026-11-30/Battle 10 | blocked | true | false | after_only | 1521=6/24；1481=6/24 | after-only:1481 |
| 佩洛伊斯(1551)<br>2026-12-02/Battle 36 | blocked | false | false | bracketed-identical | 1551=0/0；1311=6/24；1571=6/24 | missing-build:1551 (raw selected/before/after save evidence; no default zero build emitted) |
| 塞西莉亚(1671)<br>2026-12-03/Battle 39 | restored | true | true | bracketed-identical | 1671=6/24；1631=6/24；1481=6/24 | — |

- 1521：两人 raw build 都完整，但 1481 的 selected/after 与 before 原始 loadout 不同；最终 `blockedReason=after-only:1481`，不得写成当局 observed。
- 1551：现有分类器对 raw save 状态给 `bracketed-identical`，但它在 before / selected / after 都读到本人 **0 盘 / 0 副词条**；队友虽为 6/24，整队仍不完整。manifest 对 1551 的 `build=null`，0 只保留在 `rawObserved`，没有交付默认 0 build。
- 1671：现有 export 只列 1631/1481 两人；本任务把包含 1671 的完整三人列表交给同一个现有 `snapshot_evidence` 后，三人原始 loadout 得到 bracketed-identical。1671 的数值 slot 无现有身份证据，故保留 `slot=null`，没有按 attacker 或 startingStats 顺序虚构槽位。

## 前后 save SHA / mtime 与 unmatched

selected 都是实际已存在 USD 文件；before/after 是完整 roster 最近前后快照。完整 64 位 SHA 与精确 mtime 同时写入 manifest，下面为可读性缩略 SHA。

| 角色 | selected SHA / mtime | before SHA / mtime | after SHA / mtime | unmatched 原始 → 恢复后 |
|---|---|---|---|---|
| 1191 | [save](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261201_140603.bin>)<br>`478ab9ab20d9…4d84690b`<br>2026-12-01T06:06:03.848937Z | [before](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261129_141821.bin>)<br>`f25560620f41…6a1ebb38`<br>2026-11-29T06:18:21.468293Z | [after](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261201_140603.bin>)<br>`478ab9ab20d9…4d84690b`<br>2026-12-01T06:06:03.848937Z | Roxy → ∅ |
| 1501 | [save](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261201_140603.bin>)<br>`478ab9ab20d9…4d84690b`<br>2026-12-01T06:06:03.848937Z | [before](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261129_141821.bin>)<br>`f25560620f41…6a1ebb38`<br>2026-11-29T06:18:21.468293Z | [after](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261201_140603.bin>)<br>`478ab9ab20d9…4d84690b`<br>2026-12-01T06:06:03.848937Z | Sunna/Nangong Yu → ∅ |
| 1521 | [save](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261201_140603.bin>)<br>`478ab9ab20d9…4d84690b`<br>2026-12-01T06:06:03.848937Z | [before](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261129_141821.bin>)<br>`f25560620f41…6a1ebb38`<br>2026-11-29T06:18:21.468293Z | [after](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261201_140603.bin>)<br>`478ab9ab20d9…4d84690b`<br>2026-12-01T06:06:03.848937Z | Dialyn → ∅ |
| 1551 | [save](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261203_130642.bin>)<br>`71ce0aeb2881…6a507707`<br>2026-12-03T05:06:42.812466Z | [before](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261202_160749.bin>)<br>`894e61b7aaa1…f529d6be`<br>2026-12-02T08:07:49.435018Z | [after](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261203_130642.bin>)<br>`71ce0aeb2881…6a507707`<br>2026-12-03T05:06:42.812466Z | Pyrois → Pyrois |
| 1671 | [save](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261203_130644.bin>)<br>`31ac73519718…0464a400`<br>2026-12-03T05:06:44.082357Z | [before](</mnt/f/3.2/remielle/Persistent/LocalStorage/backups/USD_666_20261203_130644.bin>)<br>`31ac73519718…0464a400`<br>2026-12-03T05:06:44.082357Z | [after](</mnt/f/3.2/remielle/Persistent/LocalStorage/USD_666.bin.bak2>)<br>`3be76f70da19…a9e7f0e2`<br>2026-12-03T15:21:56.706073Z | Sobek 62000/Secilia d7b40 → ∅；保留非预期 roster 标签=Sobek 62000 |

## startingStats / hits 与单发身份门

`startingStats.available=true` 只表示有 `derived:first_hit_live` 行；不会把 null 字段补成默认值。hits 的 `rawAvailable=true` 也不等于可按 agentId 做单发。

| 角色 | startingStats member / time_s | raw hit rows | damage_owner_id 非空 | 目标 owner rows | singleHitIdentityGate |
|---|---|---:|---:|---:|---|
| 1191 | Ellen / 2.779<br>derived:first_hit_live | 676 | 0 | 0 | blocked: legacy-owner-null/等1703ec41-0ea |
| 1501 | Aria / 2.728<br>derived:first_hit_live | 891 | 0 | 0 | blocked: legacy-owner-null/等1703ec41-0ea |
| 1521 | Cissia / 0.371<br>derived:first_hit_live | 1789 | 0 | 0 | blocked: legacy-owner-null/等1703ec41-0ea |
| 1551 | Pyrois / 2.095<br>derived:first_hit_live | 2682 | 0 | 0 | blocked: legacy-owner-null/等1703ec41-0ea |
| 1671 | Secilia d7b40 / 9.546<br>derived:first_hit_live | 874 | 626 | 0 | blocked: target-owner-id-missing:1671/等1703ec41-0ea |

前四场 `damage_owner_id` 全空；1671 场虽有 626 行 1481/1631 owner，但目标 1671 为 0 行。五场均不使用 attacker 名字或 skill 前缀自救，不进入单发，也不把 0 写成 `scanned=0`。

## 命令

```bash
node scripts/zc.mjs status
node scripts/zc.mjs claim .zc/reconcile/build-recovery docs/replay-reports/build-recovery.md .claude/reports/worker-build-recovery-2026-12-04.md .zc/reconcile/build-recovery/recover.mjs .zc/reconcile/build-recovery/assert-manifest.mjs .zc/reconcile/build-recovery/manifest.json .zc/reconcile/build-recovery/save-probe.py
node scripts/reconcile-reality.mjs --inventory --json > .zc/reconcile/build-recovery/evidence/inventory.json
node .zc/reconcile/build-recovery/recover.mjs
node .zc/reconcile/build-recovery/assert-manifest.mjs
```

生成器逐场调用现有 `extract-battle-fixture.mjs`、`replay-support-evidence.mjs`、`reconcile-reality.mjs`、`export-replay-pack.mjs`，并用 `python3 -B` 运行本任务只读 [save-probe.py](<.zc/reconcile/build-recovery/save-probe.py>)。每次调用的完整 argv 和 exitCode 都写在 manifest `attempts`；export 均为 `ok_with_gaps`，缺口没有被隐藏。

## 输出尾部

```text
$ node .zc/reconcile/build-recovery/recover.mjs && node .zc/reconcile/build-recovery/assert-manifest.mjs
ellen-1191 | restored | teamAvailable=true | observed=true | alignment=bracketed-identical | blockedReason=-
airei-1501 | restored | teamAvailable=true | observed=true | alignment=bracketed-identical | blockedReason=-
xixifu-1521 | blocked | teamAvailable=true | observed=false | alignment=after_only | blockedReason=after-only:1481
peloys-1551 | blocked | teamAvailable=false | observed=false | alignment=bracketed-identical | blockedReason=missing-build:1551 (raw selected/before/after save evidence; no default zero build emitted)
secilia-1671 | restored | teamAvailable=true | observed=true | alignment=bracketed-identical | blockedReason=-
manifest=/home/kaua/projects/zzz-calculator/.zc/reconcile/build-recovery/manifest.json
{"samples":5,"rawComplete":4,"restored":3,"observed":3,"blocked":2,"singleHitIdentityPassed":0}
PASS manifest=5 battles=5 rawComplete=4 restored=3 observed=3 blocked=2 singleHitIdentityPassed=0
PASS evidence: agentId/6-discs/24-substats/save-SHA-mtime/before-after/unmatched/buildAlignment/startingStats/hits/identity-gate
exitCode=0
```

## 交付与未做项

- 生成器：[recover.mjs](<.zc/reconcile/build-recovery/recover.mjs>)；断言：[assert-manifest.mjs](<.zc/reconcile/build-recovery/assert-manifest.mjs>)；证据与五个 export pack 均在 [.zc/reconcile/build-recovery/](<.zc/reconcile/build-recovery/>)。
- 未改任何既有源码、测试、存档或 raw 日志；未复制快照；未向用户索取新数据。
- 未进入单发，五场身份门均保留 blocked；未把 after-only 写成 observed；未推断 1671 数值槽位。
- 未跑全量 / curve、未改测试、未 commit；本任务 verifier 仅为上述完整 Node 重跑与断言。
