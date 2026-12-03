# 答复计算器侧 · combat-log 补字段需求（3 条）

**来源** `\\wsl.localhost\Ubuntu\home\kaua\projects\zzz-calculator\docs\proposals\recon-log-field-requests.md`
**日期** 2026-11-29 · **判据** 全部可复跑，命令贴在每条下面

---

## ② build / buildDiscs / buildDiscSubs —— **已解决，今天就能拿到**

你的判断方向对：**这是生成侧的问题，不是本来就没有**。但它不是「表丢了」，是「从来没写进 json」。

### 事实

| 检查 | 结果 |
|---|---|
| 212 场 combat-log.json 有顶层 build / buildDiscs / buildDiscSubs | **0 场** |
| 395 个 json（含 .prev.json）里出现 buildDiscs / buildDiscSubs 字面量 | **0 个** |
| build-table.py 能为历史场次生成配装侧车 | **147 / 212 成功**（另 65 场是存档里没有那批角色） |

所以「有 .prev.json 备份的场次里备份是有这张表的」这条**不成立** —— 我扫了全部 395 个 JSON，
包括 2026-11-17/_ab/b5/combat-log.prev.json，一个都没有这三张表。这条请更新，
否则以后还会有人按「从备份恢复」的思路白找。

### 为什么以前没有

summarize.mjs 的 makeBuildSidecar() **只在战斗结束后 6 小时内**才自动跑 build-table.py：

    if (Math.abs(Date.now() - ended) > BUILD_AUTO_WINDOW_MS)   // 6 h
      return "the battle ended more than 6 h ago ... (use --build to force a replay)";

而重放历史场次时没人传 --build，所以 212 场全是 capability.build.state = unavailable。
**配装数据一直在存档里，只是一个时间窗把它挡在门外。**

### 我做了什么

1. 对全部 212 场跑了 build-table.py --in-place，**147 场写成了** combat-log-build.json 侧车。
2. 对能回放的场次跑 summarize.mjs --build：**62 场**的 combat-log.json 现在带 build / buildDiscs / buildDiscSubs，
   且 capability.build.state = **observed**（不是 derived）。
3. **你列的基准场全部在里面**：B11 / B15 / B16 / B22 / B25 / B26 / B27 / B43。
   例：B27 = Yuzuha(1411, 影画1, 音擎14121 精5, 4pc 33400 + 2pc 33000) /
   Remielle(1581, 影画0, 14158 精1, 34100+31300) / Phoenix(1641, 影画2, 14164 精1, 31300+33000)。

### 你现在就能用

    node "<Combat Logs>/.tools/summarize.mjs" "<battle 目录>" --build

字段与你 extract-battle-fixture.mjs 注释里的列**完全一致**：
build = member / agent_id / cinema_level / wengine_id / wengine_mod_level / set_4pc / set_2pc；
buildDiscs = member / slot / set_id / main_stat；buildDiscSubs = member / stat / value
（百分比词条是 ×100 的百分点值，你脚本里那条注释仍然对）。

### 那 65 场为什么不行（不是缺陷）

存档 USD_666.bin 里没有那些队员（早期 Attempt 场的 roxy / monster_transgressor / campuslead）。
build-table.py 返回 exit 3 并点名缺哪些人；要补得给 --members 或换对应存档。
**这 65 场里没有一场在你的对账基准中**（B22/B25/B26/B27 全部 success）。

---

## ① 紊乱剩余时长 T —— **日志里没有，但倍率结构已经解出来了**

### 1. T 确实不在现有日志的任何字段里（两条替代路都证伪）

| 尝试 | 判据 | 结果 |
|---|---|---|
| 用 buffSpans 里被覆盖异常状态 span 的年龄当 T | 229 行紊乱配到 AbnormalBuff_* span，算 age 与跳数相关性 | **Pearson r = 0.0192**（n=229）⇒ 无关 |
| 用相邻同元素紊乱的跳数差 ÷ 时间差反推跳间隔 | 274 对 | 中位数 **0.000**，正负各半 ⇒ 不成立 |

判据：`python -B _scratch/_req_age.py`、`python -B _scratch/_req_tick.py`。

**所以你「理论公式跟猜的自变量对不上」这个观察，可以确认不是你的反解被 bonus 污染 —— 那个自变量确实不在日志里。**

### 2. 紊乱倍率的分解结构已经解出来，而且是精确的

373 行紊乱，base_damage / scaling_value − 4.5 **全部**是某个「按元素跳数」的整数倍，**零例外**：

| 元素 | 单跳倍率（quantum） | 观测跳数范围 | n |
|---|---|---|---|
| Electric | **1.25** | 0–13 | 170 |
| Ether | **0.625** | 0–19 | 146 |
| Fire | **0.5** | 0–19 | 17 |
| Physical | **0.075** | 0–8 | 16 |
| Ice | **0.075** | 2–110 | 24 |

即 **总倍率 = 4.5 + 跳数 × 元素单跳**。4.5 = 450% 基础，与你的公式一致；
quantum 就是你说的「单跳倍率」，而且**逐元素不同**（不是常数）。

判据：`python -B _scratch/_req_exact.py` → `not an exact multiple: 0 / 373`。

### 3. 还缺的那一步

**跳数 → T 的换算率（每跳多少秒）没有观测到。** 上面两条替代路都证伪了，
所以「跳数 × 单跳 = 倍率」成立，但「跳数 = T / 跳间隔」这半边仍无证据。

要真正拿到 T 只有两条路，都需要采集侧动代码：

**a. 加一列 disorder_remaining_s**：紊乱触发时读被覆盖异常状态的剩余时长（游戏内部 float）。
   需要找到异常状态对象，属于 statelog 级别改动 —— 与 state.tsv 那个缺口同一块工作。

**b. 加一列 disorder_victim_apply_time_s**（被覆盖异常的施加时刻）。这条便宜得多：
   现在 buffSpans 里 AbnormalBuff_<n> 的 start_s **就是**施加时刻，只是紊乱行没带出来。
   有了它，T_measured = disorder_time − victim_start 就是**实测值**，不依赖任何公式。
   **我建议走 b**：数据已经在采集里了，只差一个关联。

### 顺便纠正一处口径

你说「B27 实测紊乱时刻与该元素 buffSpans 的 start_s 完全相同（间隔 0.00）」——
观察对，但**不能据此说 span 记的是「被覆盖时结束」**，因为那个 start_s 本身就是被覆盖那一刻新挂上去的。
真正能区分结束原因的是 end_s 与紊乱时刻对齐（我实测 8/8 对齐），而 buffSpans 目前**没有** end_reason 列。
要 natural / overwritten / dispelled 三态，得在 readable-log.mjs 写点侧加判断，属于同一块工作。

---

## ③ fieldwalk 回归 —— **已修两处，但根因与你判断的不同**

你的定位（18:04 那批、ActiveDynamicProp 失败、8 次后整场归零）**事实全对**，
但「新增了必填字段没加 fallback」这个因**不对**：那四个字段（ActiveDynamicProp / AttackProperty /
AttackPatternType / AttackEffect）**从 3.4.5 起就一直在这组里**，不是新加的，也没有变化。

### 真正的两个缺陷

**缺陷 A：全有或全无的门（已改）**

原逻辑：三个字段组只要有一组缺一个名字，就 decode_enabled = false，**整场所有解码列一起归零**。
这正是你看到的「无伤害记录」。

但那个理由（「部分解析会读到偏移 0」）经不起检查：未解析的槽保持 0，
而下游每个读取函数都以 off != 0 为门（readPtr / readI32 / readF32 对 0 直接返回 0）。
**所以 0 槽产生的是空格子，不是从偏移 0 读数。**

已改为**按组分别放行**：self_ok 单独就能打开解码，日志会打印
`fieldwalk: PARTIAL <client> walk ... (animEvent=miss attackProperty=ok dynamicProp=ok)`。

**缺陷 B：诊断没说清是哪种失败（已改）**

NotFound 有两种含义，需要相反的修法：

| 含义 | 该怎么修 |
|---|---|
| 这个类确实没有这个字段名（改名了） | 换匹配规则 |
| self 根本不是 ConfigEntityAnimEvent（钩子参数错了） | 查钩子 |

18:04 那批两种都长得一样，所以只能靠猜。现在 fieldwalk diag 会先打印对象的**真实类名**：

    fieldwalk diag: obj 0x… klass 0x… class "MoleMole.Config.ConfigEntityAnimEvent", N fields; ...

**必须如实说：18:04 那批的根因我还没定死。** 我一度以为 3.5 的 fieldwalk 常量把
name/type 两个 getter 弄反了（API 表 index 73 是 name、76 是 type，而 c350 用的是 0x9D5280 / 0x9D5260），
**但这个判断是错的，已回滚**：客户端在 0x9E1178 有一份**内联**的名字解码，
用的正是 +0x00 与 0xB412FB98C70EE86C（add），与 c350 完全一致。
这条错误我写进了 fieldwalk345.zig 的注释，防止下一个人重走。

### 下一步

**需要一场 3.5 新采集**（缺陷 A+B 已出厂）。日志里会出现三样新东西，任一到手就能定死：

1. class "…" —— 直接回答「是不是那个类」；
2. fieldwalk: PARTIAL … —— 说明哪组活了；
3. 若整组都活，hits.tsv 的解码列会从「全 0」变成「有值」。

---

## 附：你提到好用的部分，有一条要小修

- buildup_base × buildup_mastery × buildup_multiplier × buildup_check：不变，继续用。
- startingStats 行序 = 槽位号：不变，继续用。
- buffSpans 的 start_s / end_s 读首次异常时刻：**可用，但 end_s 在被覆盖时写的是覆盖时刻**，
  不是自然到期。上面 ① 的 b 方案就是要利用这一点。
