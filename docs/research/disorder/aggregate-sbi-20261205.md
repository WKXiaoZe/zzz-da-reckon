STATUS: ready
<!-- zc-report
{
  "version": 1,
  "task": "disorder-aggregate-sbi",
  "mode": "candidate",
  "status": "promotion_blocked",
  "files": [
    "scripts/experiments/disorder/aggregate_sbi_core.mjs"
  ],
  "stopGates": [
    {
      "id": "synthetic-recovery-and-sbc",
      "state": "blocked",
      "reason": "STOP_SBI: known-truth MdARE=0.20465566086678205>0.20 and independent discrete-uniform SBC chi-square p=0.004606401740971003<0.01; realSampleAllowed=false."
      ,"evidence": ["docs/research/disorder/aggregate-sbi-20261205.md", "docs-local/disorder-aggregate-sbi-20261205/synthetic-results.json"],
      "marker": "STOP_SBI"
    },
    {
      "id": "real-sample-and-production-promotion",
      "state": "blocked",
      "reason": "The synthetic permission gate failed, so no ABC LOBO/team evaluation or holdout consumption occurred; production defaults remain unchanged."
      ,"evidence": ["docs/research/disorder/aggregate-sbi-20261205.md"],
      "marker": "HOLDOUT_NOT_CONSUMED"
    }
  ]
}
-->

# Disorder 聚合 simulator ABC/SBI（2026-12-05）

## 0. 最终结论

**STOP_SBI。** 一维 rejection-ABC + 固定 cell discrepancy 的 synthetic 前置门未通过：固定真值恢复的 MdARE 为 **0.2046556609 > 0.20**，独立 prior-drawn SBC 的离散零假设 chi-square **p=0.0046064017 < 0.01**。因此没有派实样工人、没有运行 ABC LOBO/team、没有消费未来 holdout，也没有改生产默认。

properness、shared-cell 反例、不可识别性和 raw 守恒均通过；这些只证明评分/实现自洽，**不能抵消恢复与 SBC 失败**。本结论是已完成的负面研究（ready），不是实样精度通过，也不是生产晋升。

## 1. 范围与冻结事实

- direct hook 在 `1c9e4271` 按三次执行证据停止：H1=211/211、H2=0/211、真实新增覆盖=0。本线未重试旧 be_hit，未使用 predecessor/tick direct 字段。
- 既有样本为 16 battles/35 cells/211 valid ticks；保存输入 SHA-256=`36623bd7d263fb11385b21b0a3e844341674963272c0304c39e9d94ee5d8dcf1`，datasetHash=`94da24a5d66f0c7532249cd7afd18a61a8256ab8130cc38a0f0dc043d264b837`。synthetic 工人没有读取该实样文件。
- E3 已有 Gaussian quadrature posterior mixture；本线只评价 likelihood-free ABC，不宣称首次引入贝叶斯后验。
- 生产 src/replay/runtime/archive/raw/manualBoardData 零改动；`HOLDOUT_NOT_CONSUMED=true`。

### 既有点预测对照（不是 ABC 实样结果）

abs%/worst%，同一 35-cell outer 评价：

| protocol | legacy | mean | Exp | mixture | residual |
|---|---:|---:|---:|---:|---:|
| LOBO abs | 18.079063 | 10.966798 | 11.797073 | 11.352479 | **10.637587** |
| LOBO worst | 44.060949 | 67.776553 | 42.478595 | 54.214615 | 47.425928 |
| team abs | 18.079063 | 11.615945 | 11.706100 | **9.864712** | 10.626012 |
| team worst | 44.060949 | 70.873148 | 42.443636 | 52.501794 | 52.503187 |

residual 仅在 LOBO 点估计获胜，team 输 mixture，六条 bootstrap CI 全跨 0；本线失败后回退这些已保存的显式可选算法，生产默认仍 legacy。

## 2. 预注册模型与统计审计修正

- `log(lambda)~N(log(0.073),1)` 条件于 `[log(0.005),log(0.5)]`，拒绝采样而不 clip；4096 个先验粒子，保留距离最小 128 个等权 posterior。
- 固定 `sigma=0.5`，每 cell 抽一个 z：`lambda_cell=lambda*exp(-sigma^2/2+sigma*z)`，cell 内 n 个 overwrite 时间条件 iid。训练只用 `fitEligible && dEff>0` 的聚合摘要，保留 zero-event eligible。
- simulator 为 `X~Exp(lambda_cell)`，事件 iff `X<dEff`，`K=max(0,floor((dEff-X)/tau))`；按元素比较 `(sum y,sum tickSum)`。outer y/n 不更新训练 posterior，预测准确命名为 **training-posterior shared-component forecast**。
- 独立只读统计审计在实样前纠正三类问题：①shared lambda_cell 必须逐 component 计算 `p_c^y(1-p_c)^(n-y)` 与 y 重卷积后再混合；②固定真值恢复与 prior-drawn SBC 分批，128 粒子的 R=0..128 使用离散均匀零假设；③joint/cell-total NLL、zeroMass、bootstrap estimand 与晋升 fail-closed 预先冻结。

指导与验收工作证据位于 `docs-local/disorder-aggregate-sbi-20261205/`。方法解释沿用 [SBC2018](https://arxiv.org/abs/1804.06788)：SBC 检查计算一致性，不证明现实模型正确；模型差异背景沿用 [Kennedy–O’Hagan](https://doi.org/10.1111/1467-9868.00294)。

## 3. Synthetic 实测

### 3.1 固定真值恢复（256 datasets，lambda=0.073，sigma=0.5）

| 读数 | 实测 | 判据 | 结果 |
|---|---:|---:|---|
| median absolute relative error | **0.2046556609** | ≤0.20 | **FAIL** |
| median signed relative error | −0.0906129452 | 诊断 | — |
| central-90 lambda coverage | 0.9179687500 | [0.84,0.96] | PASS |
| central-90 mean width | 0.0748726793 | 诊断 | — |
| posterior/prior width ratio | 0.2556416452 | <1 | 收缩 |
| posterior/prior log-variance ratio | 0.1330805825 | <1 | 收缩 |

共 212 个 zero-event cells、12,105 个 right-censored applications。后验确实收缩且覆盖合格，但恢复误差门仍失败，不能用覆盖率抵消。

### 3.2 独立 SBC（256 个 lambda_true 独立抽自同一截断先验）

- rank histogram=`[10,21,20,27,27,32,23,39,34,23]`；离散 10-bin 期望由 R=0..128 的精确 multiplicities 给出。
- 修正前连续近似：`chi2=23.609375`、`p=0.0049635337`、KS=`0.1141896802`。修正只改离散均匀零假设/ECDF，**同一批 datasets、R、U、histogram 均未变**：`chi2=23.8133263221`、**`p=0.0046064017`**、KS=ECDF-max=`0.1103137112`。
- KS≤0.12 通过，但 chi-square p<0.01 失败；未换 seed、未重复抽样救门、未放宽判据。SBC=`FAIL`。

### 3.3 不可识别性

单 cell/单 pooled event count 的自由 `(lambda,sigma)` 变体存在精确 paired ridge：logLambdaRange=`1.8109010533`，五组参数的最大 event probability/effective-rate/logLik deviation 分别为 `2.22e-16/4.17e-17/7.11e-15`。sigma central-90 width ratio=`0.9444444444`（几乎不收缩），effective-rate ratio=`0.2324239818`。数据约束的是有效 cell rate，不是分别识别 lambda 与 sigma；主候选固定 sigma 是必要限制，不是已解决现实结构差异。

### 3.4 Properness、shared-cell 与守恒

| 目标 | truth expected NLL/CRPS | 最小 alternative ΔNLL/ΔCRPS | 结果 |
|---|---:|---:|---|
| single event | 2.2738654208 / 1.6151772838 | 0.0064323236 / 0.0128394383 | PASS |
| shared-cell joint | 4.0951694126 / 0.8441195930 | 0.1473907490 / 0.0409290105 | PASS |
| cell total y=1 | 1.7840804111 / 0.9662521880 | 0.0019055295 / 0.0023433174 | PASS |
| cell total y=3 | 2.4932206068 / 1.6763461347 | 0.0057189375 / 0.0100193982 | PASS |

y=0 为 delta_0；observed total=19 超出支持 18 时 zeroMass=1、NLL=null、CRPS=9.1892976066，未加 epsilon。shared-cell 反例证明“先混 pD/PMF”与正确的逐 component joint/convolution 不同。23 个 PMF 检查中 maxRawMassError=`4.4408920985e-16`、droppedComponents=0、clippedPmfEntries=0、hardViolations=0。

## 4. 实样、晋升与下一批

- synthetic 输出 `decision=STOP_SBI`、`realSampleAllowed=false`，所以 **ABC LOBO/team 点预测、joint NLL、cell-total CRPS/覆盖/宽度与 cluster bootstrap 均未运行，记 N/A**；不把 §1 旧基线冒充新候选实样。
- `aggregate_sbi_real.mjs` 与 `real-results.json` 未创建；没有实样调参或 outer 结果驱动的二次选择。
- 不晋升、不消费 holdout、不改生产。下一批停止 SBI 升级并回退现有可选算法；若未来重启，必须另有新数据/新推断依据并重新预注册，不能围绕本次 0.20/0.01 门调参。
- 用户游戏语义卡点：无。

## 5. 文件、验证与哈希

- 设计草稿提交 `e97fc03a`；synthetic 核心与测试提交 `8f4420fa`，显式路径仅 `aggregate_sbi_core.mjs` 与 `aggregate_sbi_synthetic.test.mjs`。synthetic brief 3/3 runs、统计审计 1/1 run；depth-2 均未 commit。
- 总工独立复跑：两个 `node --check` exit 0；`node --test scripts/experiments/disorder/aggregate_sbi_synthetic.test.mjs` **预期 exit 1**，`tests 7 / pass 5 / fail 2`，仅 known-truth 与 SBC 两个门断言失败。
- 复跑前后结果 SHA-256 均为 `895bee84c8830f8576a74e4f32cf042b34f76786019a4d0b2ae1cf3a37766b94`；payload SHA-256=`affbfc14ae326bc8fc5c7088d4bd268ec20aceed0f9a4050b862319e4d3f7d53`，独立重算一致。
- input SHA-256=`543fac5a945a29eb9912288d3e57ba6aac49755f784c416450a8d66bfab3bc87`；config SHA-256=`ad00965a60d7ba115ebc76c9d735b58f0127d738a89d6bca90754d3f7034eb43`。
- 未跑 full/core/check/optIn，未全局安装包，未创建生产 import。工作区其他并行改动均未纳入提交。
