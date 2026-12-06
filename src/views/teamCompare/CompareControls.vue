<template>
    <n-card size="small" :bordered="true">
      <div class="compare-controls">
        <div class="ctl-field" title="散点 = 各队在各金数档的一个点；难度曲线 = 每队自己的贪心优化路径（x 是累积难度代价，各队不对齐是特性，看形状不看同一 x）；选第三人 = 固定 2 个队友，第三槽在选定候选（职业筛选/手选）里逐个试算排名">
          <span class="ctl-label">图型</span>
          <n-radio-group v-model:value="chartMode" size="small">
            <n-radio-button value="scatter">散点</n-radio-button>
            <n-radio-button value="curve">难度曲线</n-radio-button>
            <n-radio-button value="sweep">选第三人</n-radio-button>
            <n-radio-button value="uplift">命座提升率</n-radio-button>
            <n-radio-button value="impact">Boss 环境分解</n-radio-button>
          </n-radio-group>
        </div>
        <div class="ctl-field">
          <span class="ctl-label">期数</span>
          <n-select
            v-model:value="selectedPeriodId"
            :options="periodOptions"
            size="small"
            filterable
            style="width: 240px"
            placeholder="先选期数"
          />
        </div>
        <div class="ctl-field">
          <span class="ctl-label">Boss</span>
          <n-select
            v-model:value="selectedBossId"
            :options="bossOptionsForPeriod"
            size="small"
            filterable
            style="width: 260px"
            placeholder="再选该期 Boss"
          />
        </div>
        <div class="ctl-field">
          <span class="ctl-label">预设队伍</span>
          <n-select
            v-model:value="presetGroupSel"
            :options="presetGroupOptionsC"
            size="small"
            style="width: 100px"
            placeholder="职业"
            title="一级分类：先选职业（命破/异常/强攻/击破/支援…），再选属性，最后出队伍"
          />
          <n-select
            v-model:value="presetSubSel"
            :options="presetSubOptions"
            size="small"
            style="width: 100px"
            placeholder="属性"
            title="二级分类：该职业下的属性/体系（如 强攻队·电）"
          />
          <n-select
            v-model:value="selectedPresetIds"
            :options="presetFilteredOptions"
            size="small"
            multiple
            filterable
            max-tag-count="responsive"
            :fallback-option="presetLabelOf"
            style="width: 220px"
            placeholder="选择队伍（可多选）"
            title="默认选中当前筛选分类下的队伍；框内只显示首队 +N，点开下拉可逐个勾选/清空。筛选只决定下拉列出什么，不影响已经选中的队伍（跨分类自由勾选）"
          />
          <n-select
            v-model:value="quickPickMainC"
            :options="mainCQuickOptions"
            size="small"
            style="width: 130px"
            placeholder="按主C快选"
            title="选择主C → 勾选替换为仅含该主C的队伍（其他主C的队伍移除）"
            clearable
          />
        </div>
        <slot />
        <div v-if="chartMode === 'scatter'" class="ctl-field" title="每个金档均走同一交互策略；0交互为全关原点，最优保留当前合轴，最高拉满净收益并搜交互驻点">
          <span class="ctl-label">交互档位</span>
          <n-select v-model:value="comparisonInteractionLevel" :options="comparisonInteractionOptions" size="small" style="width: 170px" />
        </div>
        <div class="ctl-field" title="操作难度是主观量（两图共用同一口径）：难度 = 有效交互贡献 + 时间压力贡献；散点图横轴同口径。按你的手感改，浏览器本地持久化；预设条目自带 weight 仍最优先">
          <n-popover trigger="click" placement="bottom-end" :style="{ width: '300px' }">
            <template #trigger>
              <n-button size="small" quaternary>算法规则和系数</n-button>
            </template>
            <div class="diff-weight-pop">
              <div class="diff-weight-tip" data-testid="difficulty-rule-summary">
                <strong>算法规则和系数</strong><br>
                明细只列有效次数，不在每行重复公式。总难度 = 各交互按当前规则计算的贡献之和 + 时间压力秒 × 时间系数（当前 {{ diffWeights.timePressure }} 点/秒）；
                需怪攻击的交互可勾选是否吃非失衡占比，下方直接调整同一套难度权重。结果仍单列总难度和时间。
              </div>
              <div class="diff-weight-row" title="时间压力 = 这套轴「要塞进战斗时间得挤出多少秒」= 合轴抵扣掉的秒 + 硬溢出剩下的秒。两者是同一笔秒数（允许溢出一部分正是因为队友可以合轴），所以只有一个权重">
                <span class="diff-weight-label">时间压力（难度点/秒）</span>
                <n-input-number v-model:value="diffWeights.timePressure" size="tiny" :min="0" :max="20" :step="0.5" style="width: 84px" />
              </div>
              <div
                v-for="row in diffWeightRows"
                :key="row.type"
                class="diff-weight-row"
                :title="row.tip"
              >
                <span class="diff-weight-label">{{ row.label }}</span>
                <n-input-number v-model:value="diffWeights.interaction[row.type]" size="tiny" :min="0" :max="20" :step="0.1" style="width: 84px" />
                <!-- 需怪攻击的交互：可开关是否吃非失衡占比（用户口径 2026-09-20「让用户抉择」） -->
                <n-checkbox
                  v-if="row.bossAttack"
                  :checked="!row.formulaOff"
                  size="small"
                  class="diff-weight-boss"
                  @update:checked="v => setBossAttackFormula(row.type, v)"
                >吃非失衡占比</n-checkbox>
                <span v-else class="diff-weight-boss-placeholder" />
              </div>
              <!-- 自编公式（可折叠；默认公式见行内提示） -->
              <n-collapse size="small" class="diff-weight-formula">
                <n-collapse-item title="自编难度公式（进阶）" name="f">
                  <div class="diff-weight-tip">
                    变量：<code>c</code>=有效次数 <code>w</code>=权重 <code>r</code>=非失衡占比(0..1)
                    <code>k</code>=指数；可用 <code>clamp/floor/max/min/pow/abs/sqrt</code>。
                    <b>幂运算写 <code>pow(a,b)</code> 或 <code>a**b</code></b>（<code>^</code> 是异或，会算错）。
                    默认：需怪攻击的 = <code>c*w/pow(max(r,0.05),k)</code>，其余 = <code>c*w</code>。
                    非法公式自动退化为 <code>c*w</code>。
                  </div>
                  <div v-for="row in diffWeightRows" :key="'f' + row.type" class="diff-weight-row">
                    <span class="diff-weight-label">{{ row.label }}</span>
                    <n-input
                      v-model:value="diffWeights.interactionFormula[row.type]"
                      size="tiny"
                      :placeholder="row.defaultFormula"
                      style="width: 200px"
                    />
                    <n-input-number
                      v-if="row.bossAttack"
                      v-model:value="diffWeights.interactionExponent[row.type]"
                      size="tiny" :min="0" :max="3" :step="0.25" style="width: 64px"
                    />
                  </div>
                </n-collapse-item>
              </n-collapse>
              <n-button size="tiny" style="margin-top: 6px" @click="resetDiffWeights">恢复默认权重</n-button>
            </div>
          </n-popover>
        </div>
        <!--
          局内滑块（用户 2026-11-18：「我修改一条难度曲线他的所有内置局内滑块」）：
          对比页此前没有任何机制滑块入口 —— 要改合轴吸收率/角色覆盖率滑块，得切到
          「资源利用率」页逐个改再切回来重算，而散点/曲线/第三人/提升率四张图共用同一份
          config 现场（曲线 worker 也走 configState）⇒ 在这里改一次，四张图都吃。
        -->
        <div class="ctl-field" title="本图型可能进场的角色声明过的**局内滑块**（合轴吸收率、各角色覆盖率/次数近似等）。改动直接写进当前配置 ⇒ 四张图共用同一份现场；标「已改」的行正在影响结果，「恢复默认」一键回到开发者声明值">
          <n-popover trigger="click" placement="bottom-end" :style="{ width: '460px' }">
            <template #trigger>
              <n-button size="small" quaternary>
                局内滑块（{{ compareSliderCustomizedCount }}/{{ compareSliderRowsAll.length }} 已改）
              </n-button>
            </template>
            <div class="diff-weight-pop slider-pop">
              <div class="diff-weight-tip">
                清单 = 当前{{ chartMode === 'sweep' ? '固定队友 + 手选候选人' : '勾选队伍' }}里各角色<b>模块声明</b>的机制滑块。
                改动<b>立刻写进当前配置</b>（四张图共用同一份现场），改完直接点计算。
              </div>
              <div v-if="compareSliderRowsAll.length === 0" class="diff-weight-tip">
                当前没有可调的局内滑块：先勾选队伍{{ chartMode === 'sweep' ? ' / 选齐固定队友' : '' }}。
              </div>
              <div v-for="row in compareSliderRowsAll" :key="row.setting.id" class="diff-weight-row">
                <span class="diff-weight-label" :title="row.setting.description">
                  {{ row.setting.label }}
                  <span v-if="isMechanicSettingCustomized(row.setting, configStore.mechanicSettings[row.setting.id])" class="slider-customized">已改</span>
                </span>
                <div v-if="row.setting.control === 'slider'" style="width: 150px; flex-shrink: 0">
                  <n-slider
                    :value="mechanicSettingDisplayValue(row.setting, configStore.getMechanicSetting(row.setting.id, row.setting.default))"
                    :min="mechanicSettingDisplayMin(row.setting)"
                    :max="mechanicSettingDisplayMax(row.setting)"
                    :step="mechanicSettingDisplayStep(row.setting)"
                    :aria-label="row.setting.label"
                    @update:value="v => setCompareSlider(row, v)"
                  />
                  <span>{{ mechanicSettingDisplayValue(row.setting, configStore.getMechanicSetting(row.setting.id, row.setting.default)) }} {{ row.setting.suffix }}</span>
                </div>
                <n-input-number v-else
                  :value="mechanicSettingDisplayValue(row.setting, configStore.getMechanicSetting(row.setting.id, row.setting.default))"
                  size="tiny"
                  :min="mechanicSettingDisplayMin(row.setting)"
                  :max="mechanicSettingDisplayMax(row.setting)"
                  :step="mechanicSettingDisplayStep(row.setting)"
                  :suffix="row.setting.suffix"
                  style="width: 108px"
                  @update:value="v => setCompareSlider(row, v)"
                />
              </div>
              <n-button v-if="compareSliderCustomizedCount > 0" size="tiny" style="margin-top: 6px" @click="resetCompareSliders">
                恢复默认（{{ compareSliderCustomizedCount }} 项）
              </n-button>
            </div>
          </n-popover>
        </div>

        <!-- 以下旋钮只服务散点（曲线口径固定为「预设基础档 + 当前 Boss」，见 difficultyCurve.ts 文件头） -->
        <template v-if="chartMode === 'scatter'">
        <div class="ctl-field">
          <span class="ctl-label">当期 Buff</span>
          <n-select
            v-model:value="buffChoice"
            :options="buffOptions"
            size="small"
            style="width: 200px"
            placeholder="自动推荐"
          />
        </div>
        <div class="ctl-field" title="第三轴 = 时间：把每队主C的首次卡池时间编码成颜色（冷=早 / 暖=晚）与点大小（越新越大）。关闭时颜色仍表示队伍身份（跟图例显隐一致）">
          <n-checkbox v-model:checked="colorByRelease" size="small">按主C实装时间着色</n-checkbox>
        </div>
        </template>
        <!-- 环境模式（只服务难度曲线图型）：勾了 = 看综合实力，不勾 = 看自身实力 -->
        <template v-if="chartMode === 'curve'">
          <!-- 环境模式（用户 2026-10-13）：勾了 = 看综合实力（各期血量膨胀 + 该期 buff），不勾 = 看自身实力 -->
          <div class="version-picks" style="margin-bottom: 4px">
            <n-checkbox
              v-model:checked="curveEnv"
              size="small"
              title="勾上 = 综合实力：每条道走**该队版本内的每一期**（该期 Boss 血量 + 该期 buff 牌）；不勾 = 自身实力：全部队用当前选中那一期、不吃 buff"
            >
              环境（按期数）
            </n-checkbox>
            <template v-if="curveEnv">
              <span>buff：</span>
              <n-select
                v-model:value="curveBuffMode"
                :options="curveBuffModeOptions"
                size="tiny"
                style="width: 190px"
              />
              <n-select
                v-if="curveBuffMode === 'manual'"
                v-model:value="curveManualBuff"
                :options="curveManualBuffOptions"
                size="tiny"
                style="width: 160px"
                placeholder="选牌"
              />
              <span>期数范围：</span>
              <n-select v-model:value="curvePeriodFrom" :options="curvePeriodOptions" size="tiny" style="width: 150px" />
              <span>→</span>
              <n-select v-model:value="curvePeriodTo" :options="curvePeriodOptions" size="tiny" style="width: 150px" />
              <span v-if="curveEnvLanes.length > 0" style="opacity: 0.75">
                （{{ curveEnvLanes.length }} 条道 = 各队 × 其版本内的期）
              </span>
              <!-- 一条道都没有时如实说明原因，否则「点了没反应」看着像坏了 -->
              <span v-else style="opacity: 0.8; color: var(--c-warning)">
                （当前队伍在这个期数范围里没有可跑的道：该队版本槽角色未收录实装版本，或选中 Boss 在这些期都没上岗）
              </span>
            </template>
          </div>
        </template>
        <!-- 选第三人：固定 2 个队友 + 候选范围（职业筛选/手选），不依赖预设队伍（求值口径同「同槽位角色对比」） -->
        <template v-if="chartMode === 'sweep'">
          <div class="ctl-field" title="第三人补进哪个槽位：其余两槽固定，该槽在候选池里逐个试算排名">
            <span class="ctl-label">第三人槽位</span>
            <n-select v-model:value="sweepSlot" :options="sweepSlotOptions" size="small" style="width: 92px" />
          </div>
          <div v-for="fs in sweepFixedSlots" :key="fs" class="ctl-field">
            <span class="ctl-label">固定·{{ slotLabels[fs] }}</span>
            <n-select
              v-model:value="sweepFixedBySlot[fs]"
              :options="agentOptions"
              size="small"
              filterable
              style="width: 132px"
              placeholder="选角色"
            />
          </div>
          <div class="ctl-field" title="候选职业（可多选）：第三人的候选范围，空 = 全部职业。比如固定蕾米埃尔+维琳娜、只勾「异常」→ 第三人在全部异常角色里比">
            <span class="ctl-label">候选职业</span>
            <n-select
              v-model:value="sweepSpecFilter"
              :options="sweepSpecOptions"
              size="small"
              multiple
              style="width: 150px"
              placeholder="全部职业"
            />
          </div>
          <div class="ctl-field" title="在职业筛选内再手选候选人（可多选，空 = 筛选后全部）">
            <span class="ctl-label">候选角色</span>
            <n-select
              v-model:value="sweepCandidateSel"
              :options="sweepCandidateOptions"
              size="small"
              multiple
              filterable
              max-tag-count="responsive"
              style="width: 170px"
              placeholder="筛选后全部"
            />
          </div>
          <div class="ctl-field" title="总限定金预算：限定 S 角色本体 1 金 + 限定音擎本体 1 金 + 影画/精炼每级 1 金；常驻/A 级角色与常驻音擎不计">
            <span class="ctl-label">限定金</span>
            <n-input-number v-model:value="sweepBudget" size="small" :min="0" :max="18" style="width: 70px" />
          </div>
          <div class="ctl-field" title="逐金贪婪挑伤害提升最大的加金组合（每名候选多算几轮，候选多时显著变慢，慎开）；关闭则按主C优先确定性分配（每名候选 1 次求值）">
            <n-checkbox v-model:checked="sweepOptimalGold" size="small">最优加金（慢）</n-checkbox>
          </div>
        </template>
        <template v-if="chartMode === 'uplift'">
          <div class="ctl-field" title="网格行 = Boss（取所选期数范围里出现过的 Boss，每 Boss 一行的最新期）；行数上限控制成本">
            <span class="ctl-label">Boss 行</span>
            <n-input-number v-model:value="upliftBossRows" size="small" :min="1" :max="9" style="width: 70px" />
          </div>
          <div class="ctl-field" title="网格列 = 环境 buff 牌（取自所选期数的最新期视图）；列数上限控制成本">
            <span class="ctl-label">Buff 列</span>
            <n-input-number v-model:value="upliftBuffCols" size="small" :min="1" :max="4" style="width: 70px" />
          </div>
          <div class="ctl-field" title="被评估的槽位（命座提升率按槽位算；缺省主C）">
            <span class="ctl-label">槽位</span>
            <n-select v-model:value="upliftSlot" size="small" :options="slotLabels.map((l, i) => ({ value: i, label: l }))" style="width: 110px" />
          </div>
          <div class="ctl-field" title="最高命座等级（默认 6；调到 3 可把成本减半）">
            <span class="ctl-label">最高命座</span>
            <n-input-number v-model:value="upliftMaxLevel" size="small" :min="1" :max="6" style="width: 70px" />
          </div>
          <div class="ctl-field" title="锁值口径：行 = 每个 Boss 用自己的锁值（各打各的）；表 = 整张表同一个锁值（同一把尺子，跨行可比）。整数台阶型命座（如克拉蕾 C1 残痕效率 +20%）对锁值极敏感，换锁值整档会跳 —— 用「表」更利于横向比">
            <span class="ctl-label">锁值</span>
            <n-select
              v-model:value="upliftLockMode"
              size="small"
              style="width: 130px"
              :options="[{ value: 'grid', label: '整表统一' }, { value: 'row', label: '逐行各自' }]"
            />
          </div>
          <div class="ctl-field" title="同时跑「不锁失衡次数」口径 ⇒ 多出「失衡通道贡献」一列（每格求值翻倍，慢）">
            <n-checkbox v-model:checked="upliftIncludeFree" size="small">含失衡通道</n-checkbox>
          </div>
          <div class="ctl-field" title="把同一格的锁值挪几档各算一遍，并排显示（用户 2026-10-28：精密计算要在不同条件下多算几个然后全都展示）。整数台阶型命座在不同锁值下会差好几倍，单点数字会被误读成「这个命座是负的」。成本 ×样本数">
            <n-checkbox v-model:checked="upliftLockSweep" size="small">多锁值采样</n-checkbox>
          </div>
        </template>
        <n-button
          type="primary" size="small" :loading="computing"
          @click="chartMode === 'scatter' ? runCompare() : chartMode === 'curve' ? runCurves() : chartMode === 'sweep' ? runSweep() : chartMode === 'uplift' ? runUpliftGrid() : impactPanel?.run()"
        >
          {{ chartMode === 'scatter' ? '计算' : chartMode === 'curve' ? '计算曲线' : chartMode === 'sweep' ? '计算第三人' : chartMode === 'uplift' ? '计算提升率网格' : '计算环境分解' }}
        </n-button>
        <n-button v-if="(chartMode === 'curve' || chartMode === 'sweep' || chartMode === 'uplift' || chartMode === 'impact') && computing" size="small" @click="chartMode === 'curve' ? cancelCurrentRun() : chartMode === 'sweep' ? cancelSweep() : chartMode === 'uplift' ? cancelUplift() : impactPanel?.cancel()">中止</n-button>
      </div>

      <!-- 进度 -->
      <div v-if="computing && progress" class="progress-bar">
        <div class="progress-fill" :style="{ width: progress.pct * 100 + '%' }"></div>
        <span class="progress-text">{{ progress.text }}</span>
      </div>

      <div v-if="!computing && chartMode === 'scatter' && points.length > 0" class="compare-note">
        共 {{ visiblePoints.length }}/{{ points.length }} 个点（图例可点显隐队伍，被隐藏的队<b>不计入坐标轴</b>）
        · 纵轴 = 伤害/血量%（100% 击杀线）· 横轴 = 操作难度（交互加权和 + 时间压力秒，见「算法规则和系数」）· 点半径 = 限定金
      </div>

      <!-- 用户 2026-10-26：「加金不该有排好的序……只能说全01这一片单薄的预设就行，要么给 ui 自己改，要么勾选贪婪，提示下一步」 -->
      <div v-if="!computing && chartMode === 'scatter' && singlePointNotice" class="compare-note">
        {{ singlePointNotice }}
      </div>

      <div v-if="!computing && chartMode === 'curve'" class="compare-note">
        已选 {{ selectedPresets.length }} 份队伍配置 · 散点使用每份配置的配装与交互设置
        · x = 操作难度（Σ交互次数×权重 + <b>时间压力秒</b>×权重，<b>自动算</b>；时间压力 = 合轴抵扣掉的秒 + 硬溢出剩下的秒 = 同一笔秒数，只挂一个权重；规则与系数都在「算法规则和系数」弹层调）
        · 每队要跑 ~10 次全量伤害（约 3~4 秒/队 ⇒ 预计 ≈{{ fmt(selectedPresets.length * 3.4 / 60, 1) }} 分钟）——
        曲线模式建议只选几支队做「难易强度」对比，跑起来可点「中止」保留已算部分。
      </div>

      <div v-if="!computing && chartMode === 'sweep' && !sweepResult" class="compare-note">
        固定 2 个队友、第三人从<b>选定范围</b>里对比（不依赖预设队伍）：「候选职业」圈范围（空 = 全部），「候选角色」可再手选子集（空 = 筛选后全部）。
        候选逐个以同一预算求值后按伤害排名。口径与时间图表页「同槽位角色对比」一致：预算感知确定性配装（主C优先，每名候选 1 次求值）或勾选「最优加金」逐金贪婪；
        不含当期 buff / 自动下位；未收敛（maxIter）候选跳过并在结果里注明。
      </div>

      <div v-if="teamPresets.length === 0" class="empty-hint">
        暂无预设队伍 —— 复制 <code>src/data/teamPresets/_template.json</code> 到同目录改名编辑（删掉
        <code>disabled</code> 字段），刷新后自动加载。加金顺序/交互清单说明见文件头注释。
      </div>
      <div v-else-if="bossPresets.length === 0" class="empty-hint">
        Boss 预设数据未加载（运行 <code>node scripts/import-nanoka-bosses.mjs</code> 生成
        <code>public/static/boss-presets.json</code>）。
      </div>
      <div v-else-if="chartMode === 'scatter' && !computing && points.length === 0" class="empty-hint guide-hint">
        勾选要对比的队伍配置，再点「计算」。每份配置生成一个散点。
        限定金只统计限定 S 角色/音擎（常驻角色如莱卡恩不计）；选择越界自动钳制到队伍档位范围。
        「最优加金（≤12金）」默认开启：≤12金自动逐金挑选伤害提升最大的加金组合（含专武本体购买，贪婪搜索，较慢），12金以上仍按预设 goldSteps 顺序；
        「自动下位」默认开启：未穿限定音擎的槽位从「下位装填池」（默认常驻 S + 预设常用 A 级，可增删）按伤害择优穿戴，A 级默认精炼 5、常驻默认精炼 3 可调，预设 wEngines 仅限定音擎保留；
        限定专武作为加金步（goldSteps 里带 wEngineId 的步骤），如星徽·比利队基础 3 金（3 角色本体、无专武），4 金起在对比里逐步买专武，改完重跑一次对比即可。
      </div>
      <div v-else-if="chartMode === 'sweep' && !computing && !sweepResult" class="empty-hint guide-hint">
        选好第三人槽位与两个固定队友 → 圈定候选（「候选职业」勾异常/命破等，或「候选角色」手选）→ 点「计算第三人」。
        固定队友不必来自同一预设队——任何角色组合都可以比；结果为候选伤害排名表（伤害占比条 + 加金明细），直接回答「这两个队友下第三人选谁」。
      </div>
      <!--
        ⚠ **难度曲线算完却一条道都没有**时必须有话说（2026-10-13 用户报「不出图」）：
        此前 `curveData` 为 null ⇒ 四张卡片的 `v-if` 全假 ⇒ **整页空白且无提示**，
        用户分不清「没数据」还是「算坏了」。这里如实说明原因与下一步动作。
      -->
      <div
        v-else-if="chartMode === 'curve' && !computing && curveRows.length > 0 && curveData === null"
        class="empty-hint guide-hint"
      >
        本批队伍在这个期数范围里**没有可跑的道**，所以没有曲线可画。环境模式（按期数）下每条道
        =（队伍 × 该队实装之后、选中 Boss 上岗的某一期），因此「一条道都没有」通常是因为：
        <b>① 选中 Boss 在你选的期数范围里没上岗</b>（换 Boss，或把「期数范围」放宽到头尾之外）；
        <b>② 队伍版本槽角色的实装晚于这些期</b>（换队伍，或用「按主C快选」选个更早实装的）；
        <b>③ 期数范围收得太窄</b>（把起点往前、终点往后各放一点）。
        不想按期数看的话，把「环境（按期数）」**取消勾选**即可回到单期口径（每队一条曲线）。
      </div>
    </n-card>
</template>

<script setup lang="ts">
import { NButton, NCard, NCheckbox, NCollapse, NCollapseItem, NInput, NInputNumber, NPopover, NRadioButton, NRadioGroup, NSelect, NSlider } from 'naive-ui'
import type { TeamCompareController } from './controller'

const props = defineProps<{ c: TeamCompareController['controls'] }>()
const {
  chartMode,
  agentOptions,
  bossOptionsForPeriod,
  bossPresets,
  buffChoice,
  buffOptions,
  cancelCurrentRun,
  cancelSweep,
  cancelUplift,
  colorByRelease,
  compareSliderCustomizedCount,
  compareSliderRowsAll,
  comparisonInteractionLevel,
  comparisonInteractionOptions,
  computing,
  configStore,
  curveBuffMode,
  curveBuffModeOptions,
  curveData,
  curveEnv,
  curveEnvLanes,
  curveManualBuff,
  curveManualBuffOptions,
  curvePeriodFrom,
  curvePeriodOptions,
  curvePeriodTo,
  curveRows,
  diffWeightRows,
  diffWeights,
  fmt,
  impactPanel,
  isMechanicSettingCustomized,
  mainCQuickOptions,
  mechanicSettingDisplayMax,
  mechanicSettingDisplayMin,
  mechanicSettingDisplayStep,
  mechanicSettingDisplayValue,
  periodOptions,
  points,
  presetFilteredOptions,
  presetGroupOptionsC,
  presetGroupSel,
  presetLabelOf,
  presetSubOptions,
  presetSubSel,
  progress,
  quickPickMainC,
  resetCompareSliders,
  resetDiffWeights,
  runCompare,
  runCurves,
  runSweep,
  runUpliftGrid,
  selectedBossId,
  selectedPeriodId,
  selectedPresetIds,
  selectedPresets,
  setBossAttackFormula,
  setCompareSlider,
  singlePointNotice,
  slotLabels,
  sweepBudget,
  sweepCandidateOptions,
  sweepCandidateSel,
  sweepFixedBySlot,
  sweepFixedSlots,
  sweepOptimalGold,
  sweepResult,
  sweepSlot,
  sweepSlotOptions,
  sweepSpecFilter,
  sweepSpecOptions,
  teamPresets,
  upliftBossRows,
  upliftBuffCols,
  upliftIncludeFree,
  upliftLockMode,
  upliftLockSweep,
  upliftMaxLevel,
  upliftSlot,
  visiblePoints,
} = props.c
</script>

<style scoped src="../comparePage/team-compare-page.css"></style>
