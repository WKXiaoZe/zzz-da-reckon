STATUS: in_progress

# Disorder 聚合 simulator ABC/SBI（2026-12-05）

## 0. 范围与冻结事实

- 本线只研究离线 candidate；生产默认、src/replay/runtime/archive/raw/manualBoardData 零改动，未来 holdout 未消费。
- direct hook 在 `1c9e4271` 按三次执行证据停止：H1=211/211、H2=0/211、真实新增覆盖=0。本线不重试旧 be_hit，不使用 predecessor/tick direct 字段。
- 输入是既有 16 battles/35 cells/211 valid ticks 的保存摘要；输入 SHA-256=`36623bd7d263fb11385b21b0a3e844341674963272c0304c39e9d94ee5d8dcf1`，datasetHash=`94da24a5d66f0c7532249cd7afd18a61a8256ab8130cc38a0f0dc043d264b837`。
- E3 已经有 Gaussian quadrature posterior mixture；本线研究的是 likelihood-free ABC 与显式 cell discrepancy，不宣称首次引入贝叶斯后验。

## 1. 已有点预测基线

abs%/worst%，均来自同一 35-cell outer 评价：

| protocol | legacy | mean | Exp | mixture | residual |
|---|---:|---:|---:|---:|---:|
| LOBO abs | 18.079063 | 10.966798 | 11.797073 | 11.352479 | **10.637587** |
| LOBO worst | 44.060949 | 67.776553 | 42.478595 | 54.214615 | 47.425928 |
| team abs | 18.079063 | 11.615945 | 11.706100 | **9.864712** | 10.626012 |
| team worst | 44.060949 | 70.873148 | 42.443636 | 52.501794 | 52.503187 |

residual 在 LOBO 点估计获胜但 team 输 mixture，六条 paired cluster-bootstrap CI 全跨 0；因此当前没有新生产默认。

## 2. 预注册推断路线

- 一维 rejection ABC：log(lambda) 先验中位数 0.073、log-SD=1、范围 [0.005,0.5]；4096 prior particles，最近 128 个等权 posterior。
- 固定 sigma=0.5 的 cell 级 lognormal discrepancy，中心化为 `lambda_cell=lambda*exp(-sigma^2/2+sigma*z)`；不联合拟合 lambda 与 sigma，避免补偿性过自信。
- 模拟仅使用训练折 n/y/dEff/element/tickSum 摘要。预测对 lambda posterior 与 z quadrature 积分；PMF 质量和、合法支持与零 hard violation 是硬门。
- synthetic/SBC 先于实样：known-truth 恢复、rank histogram/KS/chi-square、90% 覆盖、properness 与单 cell 非识别变体全部留数。门失败则不进入实样。
- 实样分布评分与保存数据同层：joint event/right-censor NLL，加上 cell total ticks 的卷积 posterior predictive NLL/CRPS/central-90 coverage/width；不读取逐事件 raw 日志。mean/mixture/residual 无原生 PMF，相应分布项记 N/A。

完整参数、种子与验收门见仓库内指导 `docs-local/disorder-aggregate-sbi-20261205/guidance.md`（gitignored 工作证据）。方法背景沿用 [SBC2018](https://arxiv.org/abs/1804.06788)：SBC 检查计算一致性，不证明现实模型正确；模型差异解释沿用 [Kennedy–O’Hagan](https://doi.org/10.1111/1467-9868.00294)。

## 3. 实验结果

Synthetic 与实样尚未验收；本节不得以设计代替实测。

## 4. 晋升与停止

晋升要求 LOBO 与 exact-team 共同胜全部前级、paired cluster-bootstrap NLL CI 上界低于 0 且 hard=0。若仅区间有可靠价值，可保留独立分布研究结论；若不可识别、SBC 失败或实样无稳定优势，记录 STOP_SBI 并回退现有显式可选算法，不消费 holdout。
