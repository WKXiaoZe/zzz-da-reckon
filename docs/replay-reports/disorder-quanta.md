# 紊乱元素量子审计：固定四场与当前完备子集

> 结论：审计工具与当前快照检查可用；任务固定四场存在 availability-drift，历史判据没有通过。
> 本文不宣称“固定四场 373 条已复现”，也不把当前有限字段子集的闭合扩大成全库闭合。

## 1. 公式与分区

对每条 Disorder 记 r = base_damage / scaling_value，按 hits.element 选量子 q：

| raw element | q |
| --- | ---: |
| Electric | 1.25 |
| Ether | 0.625 |
| Fire | 0.5 |
| Physical | 0.075 |
| Ice | 0.075 |

固定历史判据为 n = round((r − 4.5) / q)、residual = abs(r − 4.5 − nq)，要求 n ≥ 0 且 residual ≤ 1e-4。
容差是比例单位，不是百分点；每组都输出 max residual。缺文件、缺数值、总数/分组数不符、负跳数或超容差均使历史检查 exit 1。

- historical-proof / A：只读任务固定四场，固定 4.5，锁 373 条与 125/51/173/1/23，不作 bonus 折叠。
- current-scan / B：当前全库中有限 base_damage/scaling_value 子集的独立诊断；--check-current 可单独锁本次快照。
- current-scan / C：缺字段、未知元素和未解释行始终计入会计恒等式，不得排除后宣称全库闭合。

当前区遇到固定 4.5 不能解释的行时，只在“同场 + 同元素”内寻找公共基值候选族。
候选不唯一时只输出范围，不伪称唯一反推出 bonus；单行、冲突行和缺字段行不会被静默删除或逐行编造 bonus。

## 2. 可复现命令

日志根目录默认为 /mnt/f/3.2/Combat Logs，可用 COMBAT_LOG_ROOT 或 --root 覆盖。

~~~bash
npm run test:scope -- src/scripts/__tests__/auditDisorderQuanta.test.ts
node scripts/audit-disorder-quanta.mjs --check
node scripts/audit-disorder-quanta.mjs --check-historical
node scripts/audit-disorder-quanta.mjs --check-current
~~~

--check 与 --check-historical 等价；current-scan 在这两个模式下只诊断。
--check-current 单独锁当前快照 1789 = 373 + 1416、B 区分布和残差，不启用固定四场门。

测试通过公开 calcPolarDisorderDamage 比较“一跳结算 − 零跳结算”，再除以 200 转成审计比例量子。
它覆盖五种元素，并故意给面板加 250 点基础倍率 bonus 证明作差不依赖 4.5；没有导出或读取私有 ANOMALY_TICK。

## 3. 本次实测：A 固定四场 availability-drift

缺失文件的绝对路径：

/mnt/f/3.2/Combat Logs/2026-11-28/Battle 7/combat-log.json

| 战场 | 当前 Disorder | 有限 base/scaling |
| --- | ---: | ---: |
| 2026-11-25/Battle 16 | 0 | 0 |
| 2026-11-27/Battle 27 | 3 | 3 |
| 2026-11-28/Battle 1 | 0 | 0 |
| 2026-11-28/Battle 7 | 文件缺失 | 文件缺失 |

2026-11-28 目录当前只有 Attempt 1、Battle 1–5、Battle 38–43；没有 Battle 7。
因此 A 区当前只有 3/373 条，虽然这 3 条均在容差内，总数、分布和文件可用性仍失败。
没有使用其他日期、其他战场或当前全库子集替换固定样本。

## 4. 本次实测：B/C 当前扫描

本次扫描 files=285、read-errors=0、Disorder=1789。
B 区有限字段子集 373 条全部以固定 4.5 闭合；其分布是 170/146/17/16/24，不是 A 区任务分布 125/51/173/1/23。

| raw element | B 条数 | 已解释 | max residual |
| --- | ---: | ---: | ---: |
| Electric | 170 | 170 | 2.262206e-6 |
| Ether | 146 | 146 | 2.929027e-6 |
| Fire | 17 | 17 | 3.125000e-6 |
| Physical | 16 | 16 | 8.221754e-7 |
| Ice | 24 | 24 | 1.339286e-6 |

C 区缺 base_damage/scaling_value 共 1416 条，未作量子闭合。
会计恒等式为 373 fixed-explained + 0 foldable + 0 unexplained + 1416 missing = 1789 total。
本次没有非固定基值诊断组；bonus 候选与冲突保留路径由合成测试覆盖。

## 5. 实际输出尾部

### 指定测试（exit 0）

~~~text
 RUN  v4.1.10 /home/kaua/projects/zzz-calculator

 ✓ src/scripts/__tests__/auditDisorderQuanta.test.ts (10 tests) 12ms

 Test Files  1 passed (1)
      Tests  10 passed (10)
   Start at  00:00:26
   Duration  2.22s (transform 1.58s, setup 2.03s, import 25ms, tests 12ms, environment 0ms)
~~~

### node scripts/audit-disorder-quanta.mjs --check（exit 1）

~~~text
2026-11-28/Battle 7: availability-drift /mnt/f/3.2/Combat Logs/2026-11-28/Battle 7/combat-log.json (missing combat-log.json)
Electric/电感 rows=0/125 explained=0 max residual=— quantum=1.25
Ether/感电 rows=0/51 explained=0 max residual=— quantum=0.625
Fire/灼烧 rows=2/173 explained=2 max residual=1.624814e-6 quantum=0.5
Physical/强击 rows=1/1 explained=1 max residual=4.865006e-7 quantum=0.075
Ice/冻结 rows=0/23 explained=0 max residual=— quantum=0.075
A total=3/373 explained=3 missing-or-invalid=0 over-tolerance-or-unknown=0
A count-mismatches=Electric:0!=125, Ether:0!=51, Fire:2!=173, Ice:0!=23
HISTORICAL-PROOF: FAIL (availability/count/residual gate)

== current-scan · B 有限 base/scaling 子集（默认只诊断） ==
files=285 read-errors=0 total Disorder=1789
B finite=373/373 fixed-4.5-explained=373 common-base-foldable=0 unexplained=0
Electric/电感 rows=170/170 explained=170 max residual=2.262206e-6 quantum=1.25
Ether/感电 rows=146/146 explained=146 max residual=2.929027e-6 quantum=0.625
Fire/灼烧 rows=17/17 explained=17 max residual=3.125000e-6 quantum=0.5
Physical/强击 rows=16/16 explained=16 max residual=8.221754e-7 quantum=0.075
Ice/冻结 rows=24/24 explained=24 max residual=1.339286e-6 quantum=0.075
== current-scan · C 缺字段与异常行（保留在分母/诊断中） ==
C missing-base/scaling=1416/1416; 这些行未作量子闭合，不得据此宣称全库闭合
accounting=1789/1789 matches=true; unknown-numeric-element=0
bonus/common-base diagnostic groups=0 (候选不唯一时只报范围，不硬套 4.5)
CURRENT-SNAPSHOT: DIAGNOSTIC ONLY
CHECK: FAIL historical-gate=true current-gate=false
~~~

### node scripts/audit-disorder-quanta.mjs --check-current（exit 0）

~~~text
Electric/电感 rows=0/125 explained=0 max residual=— quantum=1.25
Ether/感电 rows=0/51 explained=0 max residual=— quantum=0.625
Fire/灼烧 rows=2/173 explained=2 max residual=1.624814e-6 quantum=0.5
Physical/强击 rows=1/1 explained=1 max residual=4.865006e-7 quantum=0.075
Ice/冻结 rows=0/23 explained=0 max residual=— quantum=0.075
A total=3/373 explained=3 missing-or-invalid=0 over-tolerance-or-unknown=0
A count-mismatches=Electric:0!=125, Ether:0!=51, Fire:2!=173, Ice:0!=23
HISTORICAL-PROOF: FAIL (availability/count/residual gate)

== current-scan · B 有限 base/scaling 子集（默认只诊断） ==
files=285 read-errors=0 total Disorder=1789
B finite=373/373 fixed-4.5-explained=373 common-base-foldable=0 unexplained=0
Electric/电感 rows=170/170 explained=170 max residual=2.262206e-6 quantum=1.25
Ether/感电 rows=146/146 explained=146 max residual=2.929027e-6 quantum=0.625
Fire/灼烧 rows=17/17 explained=17 max residual=3.125000e-6 quantum=0.5
Physical/强击 rows=16/16 explained=16 max residual=8.221754e-7 quantum=0.075
Ice/冻结 rows=24/24 explained=24 max residual=1.339286e-6 quantum=0.075
== current-scan · C 缺字段与异常行（保留在分母/诊断中） ==
C missing-base/scaling=1416/1416; 这些行未作量子闭合，不得据此宣称全库闭合
accounting=1789/1789 matches=true; unknown-numeric-element=0
bonus/common-base diagnostic groups=0 (候选不唯一时只报范围，不硬套 4.5)
CURRENT-SNAPSHOT: PASS
CHECK: PASS historical-gate=false current-gate=true
~~~

生产异常公式未修改；实现文件为 scripts/audit-disorder-quanta.mjs，测试为
src/scripts/__tests__/auditDisorderQuanta.test.ts。
