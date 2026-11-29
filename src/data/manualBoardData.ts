/**
 * 人工记录板 · 正式数据（**agent 录入面**）。
 *
 * 用户口径（2026-11-29）：「数据我后面再录入」、「录入我自己让agent做」。
 * ⇒ 这里就是数据的家：往 `MANUAL_BOARD_POINTS` 里加点，页面直接读，**不需要任何 UI 录入**。
 *
 * 字段口径见 `composables/manualBoard.ts` 的 `BoardPoint`；几条容易写错的：
 * · `versionNodeId` 可留空 `''` = 让看板按「队伍里最新成员的 UP 版本」自动定位；
 *   留空但成员都未收录 ⇒ 图上不画（会单列「版本未知」），不猜位置。
 * · `derivedFrom` = 基点 id（在初始值上改过的点）；改了哪些参数**不用写清单**，
 *   页面拿基点与本点的 `params` 现算 diff。
 * · `avatars` 可选：`{ agentId: 图片地址 }`，缺图就画首字圆点。
 * · `dpsSource`: 'engine' = 引擎算过一次，'manual' = 手记。
 * · `stunProfile` 可选：失衡爆发能力读数（`poolDps` / `axisDps` / `coverage` / `axisBaseCoverage` / `perSlot`）。
 *   算式单源 = `core/stunVulnRow#stunBurstCapacityOf`；缺省 = 没测（页面不画那一栏）。
 *
 * ⚠ 这里只放**已经确认过**的读数。空数组是合法状态：页面显示空态指引。
 */
import type { BoardPoint } from '@/composables/manualBoard'

export const MANUAL_BOARD_POINTS: BoardPoint[] = [
  /* ======================= 菲维丹（菲欧妮 / 维琳娜 / 蕾米埃尔） =======================
   * 数据来源：用户本机战斗日志 4 场「菲维丹」（2026-11-27 Attempt 9 / Battle 33、
   *   2026-11-28 Attempt 1 / Battle 43），夹具全部从日志 `build` 表还原（`scripts/extract-battle-fixture.mjs`）。
   *
   * 实战总伤（正确时钟、剔除 damage=0）：
   *   Attempt 9 = 209.19M、Battle 33 = 229.73M、Battle 43 = 227.55M（Attempt 1 被截断 142s，不计）
   *   ⇒ 三场均值 **222.13M**；木桩 90000×ratio ⇒ **5973 分**（用户实读 B43 = 6118 分，逐位对得上）
   *
   * 引擎（训练木桩 + 实战配装 + 实测交互 ParryH 菲2/维6、合轴率 0.40）：
   *   池模式 = 223.14M / 6000 分；轴模式 = 231.94M / 6236 分 ⇒ **加成 +3.94%**
   *   ⚠ 池模式 223.14M vs 实战 222.13M = **+0.46%**（拟合得极好）
   *   ⚠ 轴模式 231.94M vs 实战 222.13M = **+4.42%**（玩家实战排轴不如引擎的「理想轴」）
   *
   * 失衡爆发能力（B43 实测轴）：
   *   时间覆盖 c̄ = 0.2111（K=2 自然收敛）；轴模式基数加权 c̄ = 0.2365 ⇒ **B = 1.120**
   *   按角色：丹 1.651（占基数 36.2%）/ 菲 1.352（5.1%）/ 维 0.797（58.7%）
   *   ⇒ **维琳娜占 58.7% 的伤害但 B < 1**，这就是整队 B 只有 1.12 的原因。
   *   用户口径（2026-11-29）：「菲和维可以认为爆发能力为 0，纯持续；蕾米是半爆发型。」
   *
   * 另：菲柚丹（柚叶 1411 换维琳娜）2 场实测，蕾米 2 次大招 **0 次**落在失衡窗内、
   *   失衡密度从 30% 掉到 19.9% ⇒ 那是「对轴失败」，B 会掉到 0.9× 以下。**换队友会改 B。**
   */
  {
    id: 'feiweidan-dummy-2026-11',
    mainAgentId: '1641',
    teammates: ['1561', '1581'],
    versionNodeId: '',
    label: '菲维丹 · 训练木桩',
    dps: 222130000 / 180,
    dpsDeviation: 10000000 / 180,
    params: [
      { group: 'outOfCombat', key: '敌人', value: '训练木桩', unit: '' },
      { group: 'outOfCombat', key: '血量', value: '33.47', unit: '亿' },
      { group: 'outOfCombat', key: '失衡值', value: '17582.7', unit: '' },
      { group: 'outOfCombat', key: '失衡易伤', value: '1.5', unit: '倍' },
      { group: 'outOfCombat', key: '战斗时间', value: '180', unit: 's' },
      { group: 'outOfCombat', key: '菲欧妮', value: 'C2 · 涅槃初翎 14164 · 31300 4pc + 33000 2pc', unit: '' },
      { group: 'outOfCombat', key: '维琳娜', value: 'C2 · 琳琅鎏心 14156 · 33900 4pc + 33400 2pc', unit: '' },
      { group: 'outOfCombat', key: '蕾米埃尔', value: 'C0 · 14158 · 34100 4pc + 31300 2pc', unit: '' },
      { group: 'inCombat', key: '合轴率', value: '0.40', unit: '' },
      { group: 'inCombat', key: '弹刀（重）', value: '菲 2 / 维 6 / 丹 0', unit: '次' },
      { group: 'inCombat', key: '平A时间权重', value: '菲 1 / 维 0 / 丹 1', unit: '' },
      { group: 'inCombat', key: '连携次数', value: '2', unit: '次/失衡' },
    ],
    adjustments: [
      '池模式 = 引擎均匀出伤假设（不捏轴）；轴模式 = 用日志自推的三窗轴（每窗动作不同）',
      '轴模式 B = 1.120（时间覆盖 0.2111 → 基数加权入窗 0.2365）',
      '按角色 B：丹 1.651 / 菲 1.352 / 维 0.797 —— 维占伤害 58.7% 却 B<1，整队被拉平',
      '同队「菲柚丹」实测：蕾米 2 次大招 0 次进窗、失衡密度 30%→19.9% ⇒ 对轴失败，B 会掉',
    ],
    derivedFrom: null,
    note: '四场实测均值 222.13M（5973 分）；池模式拟合 +0.46%',
    createdAt: '2026-11-29',
    dpsSource: 'engine',
    stunProfile: {
      poolDps: 223140000 / 180,
      axisDps: 231940000 / 180,
      coverage: 0.2111,
      axisBaseCoverage: 0.2365,
      stunVuln: 1.5,
      perSlot: [
        { agentId: '1561', name: '维琳娜', b: 0.797, share: 0.587 },
        { agentId: '1581', name: '蕾米埃尔', b: 1.651, share: 0.362 },
        { agentId: '1641', name: '菲欧妮', b: 1.352, share: 0.051 },
      ],
    },
  },
]