STATUS: ready
<!-- zc-report
{
  "version": 1,
  "task": "disorder-bidirectional-calibration",
  "mode": "candidate",
  "status": "promotion_blocked",
  "files": [
    "scripts/experiments/disorder/bidirectional_calibration.mjs",
    "scripts/experiments/disorder/differentiable_boundary_probe.mjs",
    "scripts/experiments/disorder/active_log_audit.mjs"
  ],
  "stopGates": [
    {
      "id": "independent-holdout-and-production-default",
      "state": "blocked",
      "reason": "Retrospective 16-battle pilot is not independent external evidence; future holdout remains unconsumed and no production default is changed.",
      "evidence": ["docs-local/disorder-bidirectional-calibration-20261205/pilot-results.json"],
      "marker": "HOLDOUT_NOT_CONSUMED"
    },
    {
      "id": "event-level-data-basis",
      "state": "blocked",
      "reason": "H2 FAIL: existing logs have no unambiguous direct predecessor or tick-phase links; aggregate candidates only.",
      "evidence": ["docs-local/disorder-bidirectional-calibration-20261205/active-log-audit-results.json"],
      "marker": "eventLevelModelDataBasis"
    }
  ]
}
-->

# Disorder 双向校准：恢复审计、AI 闭环与离线 pilot（2026-12-05）

## 0. 结论

1. **恢复已完成且已按血缘去重。** 旧评估 worker `c2cd186e…` 在同一 brief 第 3/3 次恢复交回完整报告；P1 原始交付已并入 1228 行 hybrid 的 §9–§12。可微 §七原始结果仍为 `original_missing`，§8.3 是后续补做，本线 synthetic 探针是独立复现，三者没有混记。
2. **双向靠近可行，但闭环比模型容量重要。** 策划算术/守恒继续约束合法结算，AI 学 discrepancy、隐状态或剩余时序，再把跨折稳定结构变成版本化参数/规则候选，并以分歧/信息增益选下一样本。小样本与偏差日志下，AI 可搜索高维近似，却不能自动识别因果或弥补缺失机制。
3. **pilot 是有限正结果＋明确不确定性。** residual 的 LOBO abs=10.637587，点估计胜 mean/Exp/mixture；team abs=10.626012，胜 mean/Exp 但输 mixture=9.864712。独立重算无泄漏/无数值不符，然而六条 cluster-bootstrap CI 全跨 0，team 对 mixture 退化 0.761300 pp，故不消费 holdout、不生产晋升。
4. **主动选样已完成首轮证伪与采集契约。** Battle 11→Battle 9 的 H1 事件时间门通过，但 predecessor/tick 直接链接在全部 211 行均为 0；最小采集契约 golden 7 valid、9 rejected、49/49 断言通过，仍不改变真实 H2=FAIL。下一真实批只采集 predecessor/tick 字段并过新独立 95% 门，不消费未来 holdout。

## 1. 范围、证据等级与恢复审计

### 1.1 证据纪律

本报告区分四种状态：**最终消息实际到达**只采用任务书明确确认的事实；**阶段结论**不能当完整交付；**文件恢复**只证明当前盘上存在可复核 artifact，不反推旧会话最终消息曾到达；**当前文件面缺失**不等于旧结果不可恢复，旧对话可续查，必须等实际返回后区分原始交付与后续补做。当前总工起始 `list_agents(descendants)=[]`、本树 dispatch ledger 为空，开局 `zc status` 未列本任务 boundary 活跃租约；这些只是当前可见面，不能冒充父代理全部历史 sibling transcript。

### 1.2 审计表

| 工作线 | 最终消息/阶段结论实际状态 | 文件恢复状态 | 本轮处置 |
|---|---|---|---|
| 首轮 E0–E4 | 任务书确认首轮代理崩溃、后续总工已完整恢复 | `docs/research/disorder/e0-e4-hybrid-20261204.md`、主探针、AFT、results 均在；后续报告记录 5/5 与独立审计 | 直接纳入既有基线，不重复跑等价 E0–E4 |
| P0：1125 行 hybrid 阶段综述 | 起初只确认阶段结论与 Suh 来源，未把阶段结论当旧评估完整交付 | 原文件可恢复；现已由原总工合并为 1228 行/148455 bytes，SHA-256=`fff66016b16aaf887d60358965244ffe2199e95fe297adc15ec2ec588ae52e5d` | 保留主体，只吸收旧评估真正新增内容，不整篇重复 |
| P1：旧评估 worker 原始交付 | 旧 depth-2 `c2cd186e-cdab-4a41-b3fd-2cc51c1481dc` 在同一 `b-evaluation-repro-shift` 第 **3/3** 次恢复 `status:ready` 并交回完整报告；原总工 `98e13c94…` 经主代理转发到本线，未新派替代 worker | 原 §一–§六、§八与来源 [1]–[20] 已收回；§18 给出去重映射 | 纳入 §9–§12：online-A/B、split/model group、dense/packed、locked audit/OOF/cluster bootstrap、T0/T1/T2、manifest/golden；不再等其直发 |
| P2：可微模拟原始缺口与后续补做 | 旧 §七可微结果仍明确 `original_missing`，不能倒称原始成果 | 恢复后的 §8.3 是**后续补做**：AD/central-FD/ZO/Suh α-order、CRN/multi-h、tick/reset/末窗及 G1–G6；无实测性能数字 | 本轮 synthetic floor/reset 探针是另一份**独立复现**，与 §8.3 方法互证但不重复记账 |
| 本轮 pilot 独立评估 | 新派 depth-2 已返回 `status:ready`，仅验收当前 16 场 pilot，不冒充旧评估报告 | `evaluation-audit.md`、六模型重算与 20,000 次 bootstrap 均在 | 无阻断缺陷；六条 CI 跨 0，不晋升 |

### 1.3 原报告合并与验证

§18 的来源批次为 P0（阶段综述）/P1（旧原始收回）/P2（许可补做）/P3（主编修正），旧 [1]–[22] 已映射到现有书目，避免双份引用。P3 还包括把误置 §6.5 移回 §6、统一 unordered composition 与五类主对照臂。原总工最终机械校验 exit 0：112 个正文引用 ID、135 个锚点，缺锚/重复锚/本地坏链均 0，围栏 36，draft/APPEND=0；只改该 hybrid 文档，未跑训练/仿真/导出，所以这些新增内容是**研究规范而非性能证据**。

### 1.4 既有数据与未消费 holdout

唯一 pilot 输入是既有 16 场保存结果：219 ratio 行、211 有效 Disorder、35 个 scene×element cells；datasetHash=`94da24a5d66f0c7532249cd7afd18a61a8256ab8130cc38a0f0dc043d264b837`。LOBO 与 exact-team-held-out 继续使用冻结 split。未来新场 holdout **未读取、未用于选模型、选超参、排序或写结论**；本 16 场外折属于回顾性 pilot，因为候选家族的选择已受既有研究启发，不等于独立外部确认。

## 2. 学术判断：双向靠近不是把两套输出取平均

### 2.1 正向：策划简化是结构化 inductive bias

把数值策划的简化算术、资源守恒、生命周期、有限 horizon、floor/reset 和同 tick 顺序写成版本化 simulator。它提供可审计的因果语义、合法支持和零残差回退，不因 AI 可拟合就废弃。Kennedy–O'Hagan 的基本分解可写为：

```text
y_real(x) = eta(x, theta*) + delta(x) + epsilon
```
`eta` 是模拟器，`theta*` 是校准参数，`delta` 是即使最佳参数下仍存在的结构差，`epsilon` 是观测误差。忽略 `delta` 会把结构错误挤进参数并产生偏置和过度自信；但自由 `delta` 又会与 `theta` 混杂，必须靠有意义先验、固定已知参数和区分性观测约束。[KOH2001](#koh2001) [BO2014](#bo2014)

多保真/co-kriging 可以把 legacy/continuous 聚合式、Exp/mixture、显式事件模拟与实战日志放在不同层级，学习高保真相对低保真的修正；它不是假设低保真无偏，也不是用更多合成样本替代真实覆盖。[KOH2000](#koh2000) [P2017](#p2017)

### 2.2 反向：AI 学 discrepancy、隐状态和剩余时序

- **有显式似然时**：优先直接训练折内 censored likelihood / proper score，不为使用 SBI 而丢弃已知事件与右删失信息。
- **似然不可算但可前向模拟时**：ABC 用摘要距离接受样本；NPE 直接估计后验，NLE/SNL 估计似然，NRE 估计 likelihood-to-evidence ratio。顺序方法把模拟预算集中到高后验区域，但 benchmark 没有统一赢家。[ABC2002](#abc2002) [NPE2016](#npe2016) [SNL2019](#snl2019) [APT2019](#apt2019) [NRE2020](#nre2020) [SBI2020](#sbi2020) [SBIBENCH](#sbibench)
- **SBI 的对象**：理想条件下得到的是相对 `p_sim(theta)`、模拟器和观测模型的 `p_sim(theta|x)`，不是自动得到现实真值。SBC 检查贝叶斯计算/实现一致性，posterior-predictive 与真实 outer 才检查现实适配。[SBC2018](#sbc2018)
- **剩余时序**：模型输出事件时间、类型、tick/相位的联合或条件分布，保留无事件尾、右删失和有限 horizon；白盒继续结算资源与伤害，网络不得直接创造库存。

### 2.3 从残差反哺可解释规则

系统辨识从输入—事件—输出序列学习状态转移与观测模型；隐状态必须经未来外折/posterior-predictive 证明对预测有充分性，不能把任意网络 embedding 命名为机制状态。[SYSID2010](#sysid2010) SINDy 在候选函数库中用稀疏回归找少数重要项，前提是真机制在该库内可用稀疏基表示；符号回归搜索自由形式表达式，程序合成在 DSL/规约约束下搜索规则实现。三者都能把稳定残差变成人类可读的候选状态、参数或规则，但都不能把预测相关自动提升为干预因果。[SINDY2016](#sindy2016) [SR2009](#sr2009) [PS2017](#ps2017)

本项目的反哺单位按风险递增排列：①一个带版本的参数（如元素 discrepancy）；②一个显式隐状态（年龄、tick 相位、剩余窗口）；③一条稀疏规则；④程序合成的新转移。每级都必须保留旧 simulator、零残差回退、合成守恒测试、真实双 outer 和未来 holdout，禁止直接改生产默认。

### 2.4 下一场实验由分歧和信息增益选择

主动学习/OED 的目标应是预期信息，而不是挑当前测试误差最大的样本后再宣称泛化。可分别对校准参数、模型结构和剩余时序计算：

```text
IG(x) = H[p(q | D)] - E_{y~p(y|x,D)} H[p(q | D,x,y)]
```
其中 `q` 可为 `theta`、模型结构 `M` 或预测量。实际候选还需除以采集成本并满足机制/版本约束。MacKay 明确指出这些信息准则依赖假设空间正确，因此模型族共同失配时要先修结构，不能把“高分歧”解释为“接近真机制”。[AL1992](#al1992) [OED1995](#oed1995)

## 3. 可执行双向工作流

| 阶段 | 权威输入与动作 | 学习器可做/不可做 | 出门证据 |
|---|---|---|---|
| A. 结构化 simulator | 冻结资源、时间、生命周期、floor/reset、有限 T、事件优先级和版本 | 不可绕过守恒/合法支持 | 合成金标准、零硬违规 |
| B. 观测契约 | 每字段标 observed/derived_exact/inferred/simulator_only/predicted、`t0`、lineage、censor | 只用预测时可见特征 | 字段门、dataset/split hash |
| C. 折内校准 | outer train 拟合参数与预处理，inner 选超参 | 不看 outer/holdout | LOBO + exact-team 同折基线 |
| D. discrepancy/隐状态 | 学 `delta`、状态后验或剩余时序分布 | 不直接写资源/伤害，不把合成后验称现实 | joint NLL/校准/账本，零残差回退 |
| E. 结构反哺 | 将跨折稳定残差变成版本化参数/状态/规则候选 | 不从一次相关宣布机制因果 | 新候选与旧模型同门对拍 |
| F. acquisition | 用训练后模型分歧、后验不确定性/IG 选已有日志审计或新实验 | 不用目标场 actual 误差排序 | 排序冻结后才揭标签，新增样本降低 outer 不确定性 |
| G. 晋升/否决 | 双 outer、cluster bootstrap、未来 holdout 一次性确认 | 不因只赢 point MAE 或 synthetic 晋升 | 显式默认仍 legacy；负面结果归档 |

原评估 P1 对闭环的增量已去重吸收：①训练/推理 manifest 同时记录 split group 与 model group、dense/packed 映射、模型/数据/simulator/split/export 版本及 golden 矩阵；②报告 macro/micro 与同一样本联合 CRPS，校准器用训练内 OOF 拟合，paired 区间按 battle/team cluster；③未来若做合成预训练，在既有 S→R 主臂内区分 T0 frozen-probe、T1 full-finetune、T2 full-finetune+真实训练内 calibration，induction 与 transduction 不混报；④online-A/B 只能是未来通过离线与 holdout 后的独立阶段，本轮不启动。

## 4. 可微模拟边界与最小补做

Suh 等原文显示，刚性或不连续可损害一阶估计，并比较零阶与混合 `alpha-order` 估计；这支持“在同一最终目标上比较估计器”，不支持“可微模拟必然更好”。固定分支内 `b(theta)` 分段恒定时，普通 AD 几乎处处看不到 `db/dtheta`；floor/reset 的分支切换点通常不可导。离散类型少时枚举，离散参数用零阶/进化/有限差分，连续与离散混合时用共同随机数和混合估计；soft relaxation 必须另证没有改变同 tick 与资源语义。[SUH2022](#suh2022) [PG1991](#pg1991)

恢复报告 §8.3（P2 后续补做）进一步给出等预算四臂：A=pathwise AD，B=多 h central FD，C=Gaussian-smoothed zero-order/antithetic，D=忠实复现 Suh α-order 或明确命名的“离散外层 ZO+固定分支 AD”。plus/minus/antithetic 必须共享 CRN、reset、RNG stream 与 tie-break，最后比较 exact-objective 改善、墙钟和 bias/variance，而不是只报梯度范数。G1–G6 依次拦截实现错误、AD 等预算不胜、跨 h 失稳、smoothed 不迁移 exact/real、reset/RNG 不对称、缺 exact/held-out。**这是一份补做实验规范，没有实测性能。**

本线最小 dual-number 探针只独立验证“固定分支 AD 与跨阈值 FD 会分离”，不替代上述真实模拟器四臂。它使用 `J_floor=floor(theta)+0.25theta` 与阈值 2 的 reset，统一中心差分 `h=0.25`：

| case | 固定分支 AD | 中心 FD | FD−AD |
|---|---:|---:|---:|
| floor 非阈值 theta=1.25 | 0.25 | 0.25 | 0 |
| floor 跨阈值 theta=1.75 | 0.25 | 2.25 | 2 |
| reset 非阈值 theta=1.25 | 11 | 11 | 0 |
| reset 跨阈值 theta=1.75 | 11 | −29 | −40 |

两个非阈值对照一致，两个跨阈值案例明确分离。这只是 synthetic 优化边界证据，不是游戏日志实测。脚本为 `scripts/experiments/disorder/differentiable_boundary_probe.mjs`；两次输出 SHA-256=`e0787f45d41637a1b68799eb60318fb241002bcbb60d2dd80b59d4ba9f25c65b`；完整审计在 `docs-local/disorder-bidirectional-calibration-20261205/recovery-audit.md`。

## 5. Pilot：折内元素 discrepancy 与主动排序

### 5.1 预注册和泄漏防线

基座严格复用冻结 global mean/Exp 公式，Exp 保留零事件右删失。训练 cell 的 `r_i=actualMeanTicks_i-expTicks_i`，元素校正 `delta_e=sum(events_i*r_i)/(sum(events_i)+kappa)`；预测 clip 到 `[0,M_i]`，`M_i=#{k>=1:k*tau_e<dEff_i}`。`kappa in {0,4,16,64,Infinity}`，`Infinity` 是零残差 Exp。每个 outer train 内另做 inner LOBO 选 `kappa` 和 mixture 权重，outer test 只评分；这是控制模型选择偏差的必要而非充分条件，因为候选家族本身已由同一批历史数据启发。[NESTED2010](#nested2010)

同折对照为 legacy `current-alpha`、continuous `current-no-floor`、global mean、Exp、nested mean/Exp 和 residual。主读数是既有实际伤害加权 `absoluteCellPct` 与 worst-cell；本候选是点预测 discrepancy，**没有定义新 PMF，因此不声称联合右删失 NLL 改善**。

### 5.2 实测结果

**abs%/worst%，均按同一 outer cells 汇总；数字越小越好：**

| protocol | legacy | continuous | global mean | Exp | nested mixture | element residual |
|---|---:|---:|---:|---:|---:|---:|
| LOBO abs | 18.079063 | 15.847863 | 10.966798 | 11.797073 | 11.352479 | **10.637587** |
| LOBO worst | 44.060949 | 39.200290 | 67.776553 | 42.478595 | 54.214615 | 47.425928 |
| exact-team abs | 18.079063 | 15.847863 | 11.615945 | 11.706100 | **9.864712** | 10.626012 |
| exact-team worst | 44.060949 | 39.200290 | 70.873148 | 42.443636 | 52.501794 | 52.503187 |

因此 residual 在 LOBO 的 abs 相对 mean/Exp/mixture 分别改善 **0.329211/1.159486/0.714892 pp**；team 相对 mean/Exp 改善 **0.989934/1.080089 pp**，但相对 mixture **退化 0.761300 pp**。LOBO residual 的 worst 比 Exp 差 4.947333 pp，team worst 比 Exp 差 10.059551 pp；两个协议均 0/35 clip。

逐折不是一边倒：LOBO residual 胜 mean/Exp/mixture 为 **9/16、9/16、8/16**；team 为 **3/5、4/5、2/5**。inner 选出的 LOBO kappa 分布为 0:4 场、4:5 场、16:7 场；team 为 4:2 队、16:3 队。它说明“整体点伤改善”与“稳定结构/生产晋升”不是同一判据。

分组也保留退化：LOBO 普薇 abs=4.075235、卡薇=12.986770；卡薇虽胜 Exp/mixture，但略输 global mean 的 12.603906。team 普薇 abs=4.800643，输 Exp 的 4.515499；team 卡薇=12.711370，输 mixture 的 11.297467。

可解释反哺候选是 Exp tick 上的元素 `delta`：16 个 LOBO outer fit 中 ice 全正、范围 2.709485–3.437199 tick，ether 全正 0.946869–1.260899，electric 全正 0.501709–1.142294；physical 为 −0.125453–0.251543，接近零且符号不完全稳定。只把前三者列入下一版 candidate 参数，不宣称发现了新的游戏机制。

独立 depth-2 未复用生成器 overall，六模型两协议重算最大绝对差 `1.7053025658242404e-13`，12/12 worst-cell 一致；未发现 inner/outer 或 acquisition 标签泄漏。20,000 次 paired cluster bootstrap（LOBO 按 battle、team 按 exact team；种子 20261205/20261206）给出：

| protocol | residual−baseline（pp，负值为改善） | 点估计 | 95% percentile CI |
|---|---|---:|---:|
| LOBO | Exp | −1.159486 | [−2.913415, +0.855455] |
| LOBO | mixture | −0.714892 | [−3.643103, +1.899048] |
| LOBO | mean | −0.329211 | [−6.395657, +5.949075] |
| TEAM | Exp | −1.080089 | [−2.909548, +0.736771] |
| TEAM | mixture | +0.761300 | [−0.834903, +2.828240] |
| TEAM | mean | −0.989934 | [−1.645748, +0.862321] |

**六条 CI 全跨 0。** 所以本轮只能报告点估计与候选结构，不能声称统计确认改善。区间只反映已拟合 fold 的聚类抽样，不含重选模型、参数重拟合、未来场或 simulator 结构不确定性。完整独立验收与复现脚本见 `docs-local/disorder-bidirectional-calibration-20261205/evaluation-audit.md`，报告 SHA-256=`3db59c8f9b82b9ab2d52157a7a0e527804ae0ac7468a9ed6b1a7e76fc3e77c29`。

### 5.3 主动排序

LOBO 的 acquisition 只消费 outer-train 模型和 outer-test 预测时可见量：`disagreement=abs(meanDamage-expDamage)/scale`，再加 outer-train 元素残差 SE 映射的 damageSE；`scale=max(abs(current-no-floor.damage),1)`，battle score 为最大 cell score。actual 误差只能在排序冻结后回顾展示，不进入分数。该分数是可执行的审计代理，不是严格 mutual information。

| rank | 下一场原始日志审计 | score | 最大 cell | disagreement | damageSE |
|---:|---|---:|---|---:|---:|
| 1 | 2026-11-24/Battle 11 | 0.469058 | electric | 0.443694 | 0.025365 |
| 2 | 2026-11-23/Battle 9 | 0.376630 | electric | 0.354706 | 0.021924 |
| 3 | 2026-11-23/Battle 5 | 0.369331 | electric | 0.343755 | 0.025576 |
| 4 | 2026-11-27/Battle 36 | 0.335120 | electric | 0.307008 | 0.028112 |
| 5 | 2026-11-24/Battle 12 | 0.316113 | electric | 0.291595 | 0.024518 |

前五都由 electric cell 主导，说明当前分歧集中在该子组，也提示继续只采同类日志可能冗余。排序冻结后的回顾显示：Battle 11 相对 Exp 改善 4.722606 pp、却相对 mixture 退化 0.573231 pp；Battle 9 相对 Exp 改善 3.776249 pp、相对 mixture 退化 7.230272 pp。它们确有模型区分度，但回顾误差不参与 acquisition。

### 5.4 下一执行批首轮：主动选样后的可观测性证伪

acquisition top2 只用于诊断；规则 SHA=`8e280aa73da5ecff554d22a0c424c9d8894bc9862dff840c3af3dd7f991670e5`、diagnostic-only SHA=`468385d3bb4594132439f731fab95e28e05e1f33112836af0dc28cab665f00da` 冻结后才跑验证，`validationContaminated=false`。H1 要求原始 `elapsed_ms` 与 hits 内唯一 `(capture_id,result_seq)` 达 100%；H2 要求 predecessor、tick phase 及 joint 直接链接 pooled/逐场均 ≥95%。

| 分组 | 有效行 | H1 | predecessor | tick phase | joint |
|---|---:|---:|---:|---:|---:|
| top2 诊断 | 14 | **14/14 PASS** | 0/14 FAIL | 0/14 FAIL | 0/14 FAIL |
| 其余 6 场卡薇蕾独立验证 | 65 | **65/65 PASS** | 0/65 FAIL | 0/65 FAIL | 0/65 FAIL |
| 其余 8 场 secondary | 132 | **132/132 PASS** | 0/132 FAIL | 0/132 FAIL | 0/132 FAIL |
| 合计 | 211 | **211/211** | **0/211** | **0/211** | **0/211** |

同时刻 Anomaly proc、AbnormalBuff detach 对齐大量存在，但 `result_ptr` 复用也为 14/14、65/65、132/132，且 schema 明确其 pooled/reused；这些只能列 inferred，不得补成 direct。事件时间可恢复不等于事件年龄/相位可识别，故 `eventLevelModelDataBasis=FAIL`，现有日志不支持无猜测事件级模型。

完整报告 `docs-local/disorder-bidirectional-calibration-20261205/active-log-audit.md` SHA=`61a21c4738d68e889100b85bb1a61457a9ff85476d33ff42ee6e95700bb3f304`；最终结果 SHA=`c6a070c771c391a3e2b2e809a132ce823c99d06c656dccb3895cf50e7db7cebd`。采集契约 SHA=`6d5e425840125a1af3bc90a8b8ad0ab1b054ad5eafc3b0c883aedcfb3cd23683`；第 3 次 worker 断线后由总工接管，7 个有效场景、9 个负例、49/49 断言通过，所有负例 `derived=null`，原 H1/H2 未漂移。下一步只真实采集 `predecessor_result_seq` 与 last/next tick id/相位；新独立验证仍过不了同一 95% 门就停止事件级拟合，转聚合/分布或 SBI。

## 6. AI 能否比人类近似做得更好

**可以，但有条件。** AI 更适合高维连续/组合搜索、复杂交互的近似条件分布、重复摊销推断和大候选集排序；人类给出的算术与守恒则是关键结构先验。目标不是让 AI 取代这套思想，而是让它在合法结构内发现人类未写出的剩余结构，并用同一白盒闭环结算。若元素/相位/隐状态残差在新场稳定复现，AI 候选可以优于手工近似；若只记住队伍、幸存者偏差或特定版本，它会更差且更自信。

当前 16 场/5 支 exact teams 不足以支持大模型或因果机制发现。高容量路线必须先证明低维 residual 有稳定信号；缺失事件顺序、refresh、选择机制和干预变化不能由网络容量补出。真实日志的选择性/缺失若与结果相关，普通监督只会学习观测与选择机制的混合。版本变化、动作与玩家能力共同决定时，跨场外推也不是因果收益。

## 7. 下一批与证伪门

**下一执行批两个离线实验均已完成：H1 通过、H2 失败，采集契约 golden 通过。** 原 depth-2 `85cad455…` 经续跑完成日志双跑与报告；第 3 次 golden 断线后由总工接管。主动选样确实改变了下一步：不再从现有日志拟合事件级 discrepancy，而是以最小 schema 采集 predecessor、right-censor、reset、same-tick 与 tick 相位。golden 只证明候选 schema 可运算并 fail-closed，不冒充新游戏日志或真实机制，现有日志 H2=FAIL 保持不变。

并行准备一个严格冻结的下一候选：仅 ice/ether/electric 使用训练折 `delta`，physical 回退零残差；仍由 inner LOBO 选 kappa，不根据本报告 outer 结果重新调网格。只有在 LOBO 与 team 都改善 mixture/Exp 的预注册联合门、最坏 cell 不恶化且分布 NLL 同步改善时，才进入未来 holdout 的一次性确认；否则否决元素规则反哺，转向事件级多保真或 SBI。

独立 bootstrap 进一步收紧了决策：**当前候选不进入 holdout，也不改生产默认。** 先完成上述原始日志审计；若 electric 结构不能被观测支持，直接否决。若后续新候选仍在双 outer 上输 mixture 或 CI 跨 0，继续收集区分性样本/改结构，不用反复看 holdout 弥补开发集不确定性。

### 长期停止门

1. **可识别性门**：参数与 discrepancy 跨折不稳或互相补偿，固定机制参数并增加能区分二者的观测；不得继续同时放开全部旋钮。
2. **结构门**：残差方向跨 LOBO/team 变号、team 显著退化或 clip 频繁，否决该元素修正；没有重复结构就不反哺新规则。
3. **分布门**：任何新时序模型必须同时改善事件/右删失 joint NLL、校准与 battle aggregate；只赢点伤不晋升。
4. **主动学习门**：若高分新样本不能降低预注册 outer 不确定性，重做信息度量，不能盲目扩量。
5. **外部门**：未来 holdout 仅一次最终确认；一旦用于改模型/选参/排序，它就变成训练开发集，必须另收新场。
6. **生产门**：硬违规、默认漂移或部署预算失败即回退；本报告所有代码均为离线 candidate。

## 8. 复现、文件与验证

- 指导/预注册：`docs-local/disorder-bidirectional-calibration-20261205/guidance.md`；恢复明细：`recovery-audit.md`；独立验收：`evaluation-audit.md`；一手来源与访问证据：`literature.md`（均位于同一 docs-local 目录）。文献 worker 最后核对时失败且无独立报告，总工已按实际打开页面与恢复书目补齐，未伪称收到。
- 可微边界：`node --check scripts/experiments/disorder/differentiable_boundary_probe.mjs && node scripts/experiments/disorder/differentiable_boundary_probe.mjs`；工人两次运行 exit 0，JSON SHA-256=`e0787f45d41637a1b68799eb60318fb241002bcbb60d2dd80b59d4ba9f25c65b`。
- pilot：`node --check scripts/experiments/disorder/bidirectional_calibration.mjs && node scripts/experiments/disorder/bidirectional_calibration.mjs`；最终两次 exit 0，结果字节一致，SHA-256=`9f931ed3b5a6c7d8c5ccb887352ba2732f7a88927145ade420a25d0f2f3da04e`。
- 输入 SHA-256=`36623bd7d263fb11385b21b0a3e844341674963272c0304c39e9d94ee5d8dcf1`；dataset/split hashes 与冻结研究一致，`HOLDOUT_NOT_CONSUMED=true`。
- 独立验收：六模型 overall 最大绝对差 `1.7053025658242404e-13`，12/12 worst-cell 一致；报告附录复现脚本通过，报告 SHA-256=`3db59c8f9b82b9ab2d52157a7a0e527804ae0ac7468a9ed6b1a7e76fc3e77c29`。
- 干净 worktree 对拍 `1f60c8d5`（pilot 父提交）与 `54a3d28e`：`npx vue-tsc -b` 均为 exit 2、47 个既有 `error TS`，增量 0，本线文件诊断 0。共享工作区瞬时红数变化未当作本线基线。
- 小批提交：可微探针 `13469b1f`、pilot 生成器 `54a3d28e`、防断线报告草稿 `6bc86280`；最终报告定稿另行提交。每批均显式单路径且 `git show --stat` 只含本线文件。
- 主动日志审计：`node --check scripts/experiments/disorder/active_log_audit.mjs`，完整运行需显式传上述 rules/diagnostic hashes；worker 首轮双跑一致，总工 golden 最终双跑也字节一致，49/49 断言通过且 H1/H2 未漂移。
- 未跑 full/core/check/optIn，未全局安装依赖，未改生产 src/replay/DLL/原始日志/manualBoardData。E0–E4 的 5/5 是已恢复报告数字，本轮没有重复跑等价测试。

## 9. 一手来源与完整引用

<a id="koh2001"></a>
- **KOH2001 — Marc C. Kennedy & Anthony O'Hagan (2001), “Bayesian calibration of computer models”, _Journal of the Royal Statistical Society: Series B_ 63(3):425–464.** [DOI](https://doi.org/10.1111/1467-9868.00294)。校准、模型 discrepancy 与不确定性分解。

<a id="koh2000"></a>
- **KOH2000 — Marc C. Kennedy & Anthony O'Hagan (2000), “Predicting the output from a complex computer code when fast approximations are available”, _Biometrika_ 87(1):1–13.** [DOI](https://doi.org/10.1093/biomet/87.1.1)。多保真近似与 co-kriging 原始来源。

<a id="bo2014"></a>
- **BO2014 — Júlia Brynjarsdóttir & Anthony O'Hagan (2014), “Learning about physical parameters: the importance of model discrepancy”, _Inverse Problems_ 30:114007.** [出版社页](https://iopscience.iop.org/article/10.1088/0266-5611/30/11/114007)。忽略 discrepancy 的偏置/过度自信及参数混杂。

<a id="p2017"></a>
- **P2017 — Paris Perdikaris et al. (2017), “Nonlinear information fusion algorithms for data-efficient multi-fidelity modelling”, _Proceedings of the Royal Society A_ 473:20160751.** [DOI](https://doi.org/10.1098/rspa.2016.0751)。非线性多保真信息融合。

<a id="abc2002"></a>
- **ABC2002 — Mark A. Beaumont, Wenyang Zhang & David J. Balding (2002), “Approximate Bayesian Computation in Population Genetics”, _Genetics_ 162(4):2025–2035.** [DOI](https://doi.org/10.1093/genetics/162.4.2025)。ABC 摘要统计与接受近似。

<a id="npe2016"></a>
- **NPE2016 — George Papamakarios & Iain Murray (2016), “Fast ε-free Inference of Simulation Models with Bayesian Conditional Density Estimation”, NeurIPS 29.** [arXiv](https://arxiv.org/abs/1605.06376)。NPE 一手方法。

<a id="snl2019"></a>
- **SNL2019 — George Papamakarios, David Sterratt & Iain Murray (2019), “Sequential Neural Likelihood: Fast Likelihood-free Inference with Autoregressive Flows”, AISTATS, PMLR 89:837–848.** [PMLR](https://proceedings.mlr.press/v89/papamakarios19a.html)。似然不可算时学习似然并顺序集中模拟。

<a id="apt2019"></a>
- **APT2019 — David Greenberg, Marcel Nonnenmacher & Jakob Macke (2019), “Automatic Posterior Transformation for Likelihood-Free Inference”, ICML, PMLR 97:2404–2414.** [PMLR](https://proceedings.mlr.press/v97/greenberg19a.html)。顺序神经后验估计。

<a id="nre2020"></a>
- **NRE2020 — Joeri Hermans, Volodimir Begy & Gilles Louppe (2020), “Likelihood-free MCMC with Amortized Approximate Ratio Estimators”, ICML.** [arXiv](https://arxiv.org/abs/1903.04057)。学习 likelihood-to-evidence ratio 并嵌入 MCMC。

<a id="sbi2020"></a>
- **SBI2020 — Kyle Cranmer, Johann Brehmer & Gilles Louppe (2020), “The frontier of simulation-based inference”, _PNAS_ 117(48):30055–30062.** [DOI](https://doi.org/10.1073/pnas.1912789117)。SBI 逆问题与方法版图。

<a id="sbibench"></a>
- **SBIBENCH — Jan-Matthis Lueckmann et al. (2021), “Benchmarking Simulation-Based Inference”.** [arXiv](https://arxiv.org/abs/2101.04653)。指标敏感、顺序估计样本效率与无统一赢家。

<a id="sbc2018"></a>
- **SBC2018 — Sean Talts et al. (2018), “Validating Bayesian Inference Algorithms with Simulation-Based Calibration”.** [arXiv](https://arxiv.org/abs/1804.06788)。计算一致性验证，不代替现实适配。

<a id="sysid2010"></a>
- **SYSID2010 — Lennart Ljung (2010), “Perspectives on system identification”, _Automatica_ 46(1):1–10.** [DOI](https://doi.org/10.1016/j.automatica.2009.11.001)。状态空间、模型结构、辨识与验证的关系。

<a id="sindy2016"></a>
- **SINDY2016 — Steven L. Brunton, Joshua L. Proctor & J. Nathan Kutz (2016), “Discovering governing equations from data by sparse identification of nonlinear dynamical systems”, _PNAS_ 113(15):3932–3937.** [全文](https://pmc.ncbi.nlm.nih.gov/articles/PMC4839439/) [DOI](https://doi.org/10.1073/pnas.1517384113)。候选函数空间中的稀疏动力学发现。

<a id="sr2009"></a>
- **SR2009 — Michael Schmidt & Hod Lipson (2009), “Distilling Free-Form Natural Laws from Experimental Data”, _Science_ 324(5923):81–85.** [DOI](https://doi.org/10.1126/science.1165893)。自由形式符号规律搜索的案例与适用边界。

<a id="ps2017"></a>
- **PS2017 — Sumit Gulwani, Oleksandr Polozov & Rishabh Singh (2017), “Program Synthesis”, _Foundations and Trends in Programming Languages_ 4(1–2):1–119.** [DOI](https://doi.org/10.1561/2500000010)。DSL、规约与程序搜索。

<a id="al1992"></a>
- **AL1992 — David J. C. MacKay (1992), “Information-Based Objective Functions for Active Data Selection”, _Neural Computation_ 4(4):590–604.** [作者机构页](https://authors.library.caltech.edu/records/efefp-2j353) [DOI](https://doi.org/10.1162/neco.1992.4.4.590)。预期信息量及假设空间正确的边界。

<a id="oed1995"></a>
- **OED1995 — Kathryn Chaloner & Isabella Verdinelli (1995), “Bayesian Experimental Design: A Review”, _Statistical Science_ 10(3):273–304.** [DOI](https://doi.org/10.1214/ss/1177009939)。贝叶斯实验设计与效用。

<a id="suh2022"></a>
- **SUH2022 — Hyung Ju Suh, Max Simchowitz, Kaiqing Zhang & Russ Tedrake (2022), “Do Differentiable Simulators Give Better Policy Gradients?”, ICML, PMLR 162:20668–20696.** [PMLR](https://proceedings.mlr.press/v162/suh22b.html)。不连续/刚性下的一阶、零阶与混合估计。

<a id="pg1991"></a>
- **PG1991 — Paul Glasserman (1991), _Gradient Estimation via Perturbation Analysis_, Kluwer.** [DOI](https://doi.org/10.1007/978-1-4615-4022-9)。pathwise derivative 与事件分支边界。

<a id="nested2010"></a>
- **NESTED2010 — Gavin C. Cawley & Nicola L. C. Talbot (2010), “On Over-fitting in Model Selection and Subsequent Selection Bias in Performance Evaluation”, _JMLR_ 11:2079–2107.** [JMLR](https://jmlr.org/papers/v11/cawley10a.html)。inner 选择与 outer 评价必须分离。

---

**当前 brief：ready（研究完成，production promotion blocked）。续作：首轮日志证伪 ready；最小采集契约 synthetic golden ready；真实事件级数据门仍 FAIL。**
