<template>
    <!-- 难度曲线：每队自己的贪心提升路径（x = 自动算的操作难度，各队不对齐是特性） -->
    <n-card v-if="curveData" size="small" :bordered="true" class="chart-card">
      <template #header>
        <div class="curve-head">
          <span>难度曲线（{{ curveData.series.length }} 队可见 · 每队自己的 x）</span>
          <n-radio-group v-model:value="curveView" size="small">
            <n-radio-button value="2d">2D 折线</n-radio-button>
            <n-radio-button value="3d">3D 版本轴</n-radio-button>
          </n-radio-group>
        </div>
      </template>
      <div class="curve-context">
        <div class="curve-context-head">
          <b>本次比较的背景条件</b>
          <span class="td-muted">（这张图的口径上下文；右侧可整段复制）</span>
          <n-button size="tiny" quaternary @click="copyCurveContext">{{ curveContextCopied ? '已复制 ✓' : '复制' }}</n-button>
        </div>
        <pre class="curve-context-text">{{ curveContextText }}</pre>
      </div>
      <div class="compare-note curve-note">
        <b>每条曲线固定一份队伍配置和一个 Boss 场景</b>（配装取该行配置）
        ，<b>只让「操作难度」从全关爬到全开</b>——配置不参与曲线（金数提升/换装在散点图型与「角色兑现」看）。
        x = 该队<b>自动算的</b>操作难度<b>绝对值</b>（Σ交互次数×权重 + <b>时间压力秒</b>×权重；交互次数取这一档<b>实打</b>的次数，
        不是预设声明——联合策略调低弹刀、般岳补交互都会算进去；<b>时间压力 = 合轴抵扣掉的秒 + 硬溢出剩下的秒</b>——
        允许溢出一部分正是因为队友可以合轴，所以这是同一笔秒数、只挂一个权重；
        交互/时间压力权重都在「难度权重」弹层调），<b>与散点页横轴同一把尺</b>。
        y = 伤害/血量%。<b>各队起点/走向不齐是特性</b>：比形状（起点 / 斜率 / 天花板 / 提升倍数）；
        <b>虚线段 = 难度回落</b>：那一步的杠杆把交互次数/时间压力减掉了（难度降而伤害升 = 白拿的优化，贪心优先做），
        所以折线会往左走一段（V 型就是这么来的）。
        曲线只算<b>少量关键旋钮点</b>（<b>最低 / 刚好实现轴模式 / 重大进步 / 最高</b>）——旋钮只有两个：
        <b>操作难度</b>（交互次数，非纯收益 ⇒ 取最优分配）与<b>时间压力</b>（合轴吸收率，纯收益 ⇒ 拉满）。
        每点如实报<b>轴态</b>（完整轴 / 跳过 N 招 / 轴不可行 / —）：低难度达不到资源要求而弃轴或跳过招式，
        <b>标注没正常打完就行</b>；高难度到一定程度才打得完。每队约 3~4 秒。
      </div>
      <!-- 3D 版本轴（用户 2026-09-19）：x = 难度、深度 = 版本（预设里在变化的那个角色）、z = 伤害/血量% -->
      <div v-if="curveView === '3d'" class="chart-area">
        <div class="compare-note curve-note">
          <b>版本轴 = 预设队伍里在变化的那个角色</b>（缺省取变化最多的槽位：{{ slotName(versionAxis.defaultSlot) }}），
          同主 C 比不同击破手、同击破手比不同版本主 C 都用它；道序按角色 id 升序（≈ 发布序）。
          <template v-if="versionAxis.ambiguous">
            <b>多个槽位在变</b>（{{ versionAxis.varyingSlots.map(slotName).join(' / ') }}），可逐队指定当版本的角色：
          </template>
        </div>
        <div v-if="versionAxis.ambiguous" class="version-picks">
          <span v-for="lane in versionAxis.lanes" :key="lane.presetId" class="version-pick" :style="{ borderColor: colorOf(lane.presetId) }">
            <span class="ldot" :style="{ background: colorOf(lane.presetId) }"></span>{{ lane.name }}：
            <n-select
              :value="versionOverrides[lane.presetId] ?? versionAxis.defaultSlot"
              :options="versionSlotOptions(lane.presetId)"
              size="tiny"
              style="width: 150px"
              @update:value="v => setVersionOverride(lane.presetId, v)"
            />
          </span>
        </div>
        <div class="version-picks" style="margin-bottom: 4px">
          <span>z 口径：</span>
          <n-radio-group v-model:value="curveZMode" size="small">
            <n-radio-button value="percent">伤害/血量%（击杀线平面）</n-radio-button>
            <n-radio-button value="absolute">绝对伤害 + Boss 血量膨胀</n-radio-button>
          </n-radio-group>
          <span v-if="bossHpCurve.length === 0" style="opacity: 0.7">
            （{{ selectedBoss?.name }} 在当前版本道区间里没有血量记录——膨胀曲线不出，伤害仍可比）
          </span>
        </div>
        <div class="compare-note curve-note">
          <b>版本轴上的血量膨胀曲线</b>（用户 2026-10-13）：<b>虚线 + 垂面</b> = 选中 Boss 的血量剖面，
          横轴位置与各队版本道<b>同一坐标</b>，覆盖道位区间内的<b>每一个版本</b>（同一版本多期取平均；
          该 Boss 没上岗的版本折线跨空档直连，不插值）。两档 z 口径都用它当参考线：
          <b>伤害/血量%</b> 档 = 各版本血量 ÷ <b>当期血量</b>（= 血量膨胀指数，100% 就是当期那把共享尺）；
          <b>绝对伤害</b> 档 = 血量绝对值本身，与各队绝对伤害同一把尺（比的是伤害与血量谁涨得快）。
          位移虚线段 = 难度回落（与 2D 同语义）。
        </div>
        <DifficultyCurve3DChart
          :series="curveData.series"
          @pick="onCurve3dPick"
          :lanes="chart3dLanes"
          :cost-max="curveData.costMax"
          :ratio-max="curveViewport.y.max"
          :color-of="colorOf"
          :point-label="pointLabel"
          :axis-label="curveEnv ? '危局期数（环境：各期血量+buff）' : `版本（${slotName(versionAxis.defaultSlot)}）`"
          :z-mode="curveZMode"
          :abs-max="curveZAbsMax"
          :base-hp="selectedPhase?.hp ?? 0"
          :boss-curve="{ name: `${selectedBoss?.name ?? ''} 血量`, points: bossHpCurve }"
        />
      </div>
      <div v-else class="chart-area">
        <svg :viewBox="viewBox" class="compare-svg" data-chart-root="curve-2d">
          <line v-for="(v, i) in curveYTicks" :key="'cyg' + i" :x1="padL" :y1="curveYOf(v)" :x2="padL + plotW" :y2="curveYOf(v)" class="chart-grid" />
          <text data-chart-axis="y-tick" v-for="(v, i) in curveYTicks" :key="'cyt' + i" :x="padL - 6" :y="curveYOf(v) + 4" text-anchor="end" class="chart-tick" font-size="10">{{ v }}%</text>
          <line v-for="(t, i) in curveXTicks" :key="'cxg' + i" :x1="t.x" :y1="padT" :x2="t.x" :y2="padT + plotH" class="chart-grid-x" />
          <text data-chart-axis="x-tick" v-for="(t, i) in curveXTicks" :key="'cxt' + i" :x="t.x" :y="padT + plotH + 16" text-anchor="middle" class="chart-tick" font-size="10">{{ t.label }}</text>

          <!-- 击杀线：**域内**就画实线；**域外**（数据只到几十%时为了不浪费纵向空间而抬出画面）
               就在顶边画一条带 ⤒ 的短标并写真实值——不许让它静默消失，也不许为它把数据压扁。 -->
          <template v-if="curveViewport.y.max >= 100">
            <line :x1="padL" :y1="curveYOf(100)" :x2="padL + plotW" :y2="curveYOf(100)" class="curve-kill-line time-exceeded" stroke-dasharray="6,4" opacity="0.8" />
            <text data-chart-label data-chart-label-kind="reference" :x="padL + 4" :y="curveYOf(100) - 4" class="curve-kill-label time-exceeded" font-size="10">击杀线 100%</text>
          </template>
          <template v-else>
            <line :x1="padL" :y1="padT" :x2="padL + plotW" :y2="padT" class="curve-kill-line time-exceeded" stroke-dasharray="6,4" opacity="0.55" />
            <text data-chart-label data-chart-label-kind="reference" :x="padL + 4" :y="padT + 12" class="curve-kill-label time-exceeded" font-size="10">击杀线 100% ⤒ 在画面之上（纵向已按数据缩放）</text>
          </template>

          <text data-chart-axis="x-title" :x="padL + plotW / 2" :y="padT + plotH + 34" text-anchor="middle" class="chart-axis-label" font-size="11">操作难度绝对值（交互加权 + 时间压力，与散点同尺）</text>
          <text data-chart-axis="y-title" :x="14" :y="padT + plotH / 2" text-anchor="middle" class="chart-axis-label" font-size="11" transform="rotate(-90 14 0)">伤害/血量 %</text>

          <!-- **X 轴断口**（用户 2026-10-25「跨度太大，大面积只是横线」）：
               只有真压过才画。断口画成两条斜线 + 「压掉 N 点」，读者一眼知道这段不是线性的。 -->
          <g v-if="curveViewport.x.breaks.length > 0" class="curve-x-breaks">
            <g v-for="(b, bi) in curveViewport.x.breaks" :key="'cxb' + bi">
              <line
                :x1="curveXOf(b.to) - 3" :y1="padT" :x2="curveXOf(b.to) + 3" :y2="padT + plotH"
                class="curve-x-break-line" stroke-width="1.4"
              />
              <text data-chart-label data-chart-label-kind="reference" :x="curveXOf(b.from) + 4" :y="padT + plotH - 6" class="curve-x-break-label" font-size="9">
                ⇥ 压掉 {{ fmt(b.to - b.from, 0) }} 点
              </text>
            </g>
          </g>

          <g v-for="(s, si) in curveSeriesPx" :key="'cs' + si">
            <line
              v-for="(g, gi) in s.segs" :key="'cs' + si + '-' + gi"
              :x1="g.x1" :y1="g.y1" :x2="g.x2" :y2="g.y2"
              class="curve-seg"
              :stroke="s.color" :stroke-width="g.back ? 1.6 : 2" :opacity="g.back ? 0.7 : 0.9"
              :stroke-dasharray="g.back ? '4,3' : undefined"
            />
            <!-- 曲线点：**可点** ⇒ 下方展开该档资源池（用户 2026-10-16）。命中区比可见圆大
                 （r=3.5 太小点不中）：外包一层 r=9 的透明圆接指针事件。 -->
            <g v-for="(p, pi) in s.pts" :key="'cp' + si + '-' + pi">
              <!-- **轴态形状**（R10，用户 2026-10-16）：编码唯一事实源 = `axisMarker.ts#axisMarkerOf`。
                   ⚠ 用 `path` 而不是 `circle` + 派生 `fill`：SVG 呈现属性（`fill`/`stroke` 属性）
                   会被任何类选择器压掉（见 UI_THEME_GUIDE §4），而**双色**（半实心）必须跨两个形状。
                   故这里把「实心/半实心/空心」都写成显式 path：颜色仍由队伍色 s.color 表达。 -->
              <path
                v-if="p.axisShape === 'solid'"
                :d="dotPath(p.cx, p.cy, 3.5)" :fill="s.color" opacity="0.9" class="scatter-dot"
              />
              <path
                v-else-if="p.axisShape === 'half'"
                :d="halfPath(p.cx, p.cy, 4)" :fill="s.color" opacity="0.9"
                class="scatter-dot scatter-axis-half" :style="{ stroke: s.color }"
              />
              <path
                v-else
                :d="dotPath(p.cx, p.cy, 3.5)" fill="none" :style="{ stroke: s.color }"
                class="scatter-dot scatter-axis-hollow" stroke-width="1.4"
              />
              <circle
                :cx="p.cx" :cy="p.cy" :r="9" fill="transparent"
                :class="{ 'curve-hit': canInspectPoint(p), 'curve-hit-on': isPoolOpen({ laneKey: s.laneKey, point: p.point, cost: p.cost }) }"
                @mouseenter="curveHover = { si, pi }" @mouseleave="curveHover = null"
                @click="inspectCurvePoint(s.laneKey, p, 'point')"
              >
                <title>{{ `${s.label} · ${pointLabel(p.point)} · ${p.axisLegend}：点击查看该档资源池` }}</title>
              </circle>
            </g>
            <!-- **曲线外的补充点**（用户口径 2026-10-14「同 x 难度的不同 y，是难度曲线外面的
                 补充点」）：空心菱形 + 名称/Δ伤害小字。与曲线点（实心圆）**不同形状** ⇒ 一眼看出
                 「它在曲线外面」；不连线（它不在曲线上，只是同一难度上的另一个选择）。 -->
            <g v-for="(a, ai) in s.altPts" :key="'ca' + si + '-' + ai" class="curve-decoration">
              <path
                class="curve-alt"
                :d="`M ${a.cx} ${a.cy - 5} L ${a.cx + 5} ${a.cy} L ${a.cx} ${a.cy + 5} L ${a.cx - 5} ${a.cy} Z`"
                fill="none" :stroke="a.color" stroke-width="1.6" opacity="0.95"
              />
              <text data-chart-label data-chart-label-kind="value" :x="a.cx" :y="a.cy + 15" text-anchor="middle" class="curve-jump-label curve-alt-label" font-size="9">{{ a.text }}</text>
            </g>
            <!-- **非轴参照点**（用户口径 2026-10-16：「我本意是想展示**非轴模式**的数据的，
                 表示**模拟均匀战斗**而不是集中利用失衡易伤」）：
                 灰色空心小圆 + 虚线连线 —— 表示「同一支队关掉轴、易伤按时间均匀摊」时的走法。
                 与曲线（实心圆 + 实线，集中利用失衡易伤）形状与线型都不同，一眼可分。 -->
            <template v-if="s.noAxisPts.length > 1">
              <line
                v-for="(p, pi) in s.noAxisPts.slice(1)" :key="'cna-l' + si + '-' + pi"
                :x1="s.noAxisPts[pi]!.cx" :y1="s.noAxisPts[pi]!.cy"
                :x2="p.cx" :y2="p.cy"
                class="curve-noaxis-seg" stroke-width="1.2"
              />
            </template>
            <circle
              v-for="(p, pi) in s.noAxisPts" :key="'cna' + si + '-' + pi"
              :cx="p.cx" :cy="p.cy" r="2.5" fill="none"
              class="curve-noaxis-dot" stroke-width="1.2"
            >
              <title>{{ `${s.label} · 非轴参照（关掉轴、易伤按时间均匀摊）：难度 ${fmt(p.cost, 1)} · 伤害 ${compact(p.dmg)}（${fmt(p.ratio, 1)}%）` }}</title>
            </circle>
            <!-- 关键次数跃迁标注（「多了一次」量级）：加一圈 + 点上方文字 -->
            <g v-for="(j, ji) in s.jumpPts" :key="'cj' + si + '-' + ji" class="curve-decoration">
              <circle :cx="j.cx" :cy="j.cy" r="6.5" fill="none" :stroke="s.color" stroke-width="1.2" opacity="0.85" />
              <text
                data-chart-label data-chart-label-kind="value" v-if="j.labeled" :x="j.cx" :y="j.cy - 11 - j.lane * 15"
                text-anchor="middle" class="curve-jump-label" font-size="9"
              >{{ j.text }}</text>
            </g>
            <!-- **被轴砍掉的档**（R10，用户 2026-10-16「4 失衡但某些招式没打出来」）：
                 画在曲线**下方**、不连线、**打叉**。与上面的截断方框（交互被时间线砍）是两回事：
                 那个是「打了但砍短」，这个是「整档不成立」（`axisRequirementMet` 为假）。
                 可点 ⇒ 展开该档资源池（与被砍档同一条 `inspectCurvePoint` 链）。 -->
            <g v-for="(c, ci) in s.cutPts" :key="'cc' + si + '-' + ci">
              <path
                :d="crossPath(c.cx, c.cy, 3.2)" fill="none" :style="{ stroke: s.color }"
                class="scatter-dot curve-axis-cut" stroke-width="1.3" opacity="0.75"
                @mouseenter="cutHover = { si, ci }" @mouseleave="cutHover = null"
                @click="inspectCurvePoint(s.laneKey, c as unknown as CurveDatum, 'axisTruncated', c.reason)"
              >
                <title>{{ `${s.label} · ${pointLabel(c.point)} · 轴态：${c.legend}：点击查看该档资源池` }}</title>
              </path>
            </g>
            <!-- 截断提醒（用户 2026-10-06）：这一档交互被砍 ⇒ 空心方框 + 「还差 N 次」小字。
                 与跃迁标注（圆环 + 文字）用**不同形状**区分，且文字走同一套分道/碰撞剔除防重叠。 -->
            <g v-for="(t, ti) in s.truncPts" :key="'ct' + si + '-' + ti" class="curve-decoration">
              <rect
                :x="t.cx - 4" :y="t.cy - 4" width="8" height="8" rx="1"
                fill="none" :stroke="s.color" stroke-width="1.3" stroke-dasharray="2,1.5" opacity="0.95"
              />
              <text
                data-chart-label data-chart-label-kind="value" v-if="t.labeled" :x="t.cx" :y="t.cy - 11 - t.lane * 15"
                text-anchor="middle" class="curve-trunc-label" font-size="9"
              >{{ t.text }}</text>
            </g>
          </g>
          <g v-if="curveModifiedMarker" class="point-modified-marker" data-testid="curve-modified-marker">
            <line :x1="curveModifiedMarker.x" :y1="curveModifiedMarker.sourceY" :x2="curveModifiedMarker.x" :y2="curveModifiedMarker.y" class="point-modified-link" />
            <path :d="modifiedDiamondPath(curveModifiedMarker.x, curveModifiedMarker.y, 6)" class="point-modified-diamond">
              <title>{{ `局部修改后：${compact(curveModifiedMarker.damage)}（${fmt(curveModifiedMarker.ratio, 2)}%）；原曲线点保留` }}</title>
            </path>
          </g>

          <g v-if="curveHoverPt" class="chart-hover-layer">
            <rect :x="curveTtX" :y="curveTtY" :width="curveTtW + 8" :height="curveTtH + 8" rx="3" class="chart-tooltip-box" />
            <text data-chart-label data-chart-label-kind="tooltip" v-for="(line, li) in curveHoverTips" :key="'ctt' + li" :x="curveTtX + 4" :y="curveTtY + 13 + li * 13" class="chart-tooltip-text" font-size="10">{{ line }}</text>
          </g>
        </svg>

        <!-- 图例（点击显隐该队曲线；隐藏的队同时退出坐标轴与两张明细表） -->
        <div class="chart-legend">
          <span class="legend-hint">
            实心圆 = <b>轴模式</b>（失衡易伤集中在轴内高倍率招式）｜
            灰色空心圆 + 虚线 = <b>非轴参照</b>（同一支队关掉轴）——
            <template v-if="noAxisVulnShare != null">
              当前口径：<b>你填的易伤贡献率 {{ Math.round(noAxisVulnShare * 100) }}%</b>（非轴不自动认领；
              <template v-if="noAxisVulnShare < 1">低于 100% = 你认为只兑现了这么多失衡易伤</template>
              <template v-else>100% = 每招按同一比例吃易伤，完全均匀摊</template>）
            </template>
          </span>
          <!-- **轴态图例**（R10，用户 2026-10-16「不知道是无轴 / 完整 4 失衡 / 还是某些招式没打出来」）：
               编码 = 填充形状（不是颜色——颜色已被队伍身份色占用，且同队四点同色）⟹ 双主题 + 色盲都可分。 -->
          <span class="legend-hint curve-axis-legend">
            <b>轴态</b>（形状 = 轴态，颜色仍 = 队伍）：
            <span v-for="(lg, li) in axisLegend" :key="'ax' + li" class="curve-axis-legend-item">
              <svg data-chart-root="curve-axis-legend" class="curve-axis-legend-icon" viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
                <path v-if="lg.shape === 'solid'" :d="dotPath(8, 8, 4)" class="curve-axis-legend-shape" />
                <template v-else-if="lg.shape === 'half'">
                  <path :d="halfPath(8, 8, 4.5)" class="curve-axis-legend-shape" />
                  <path :d="dotPath(8, 8, 4.5)" fill="none" class="curve-axis-legend-ring" />
                </template>
                <path v-else-if="lg.shape === 'hollow'" :d="dotPath(8, 8, 4)" fill="none" class="curve-axis-legend-ring" />
                <path v-else :d="crossPath(8, 8, 4)" fill="none" class="curve-axis-legend-ring" />
              </svg>
              {{ lg.legend }}<template v-if="lg.onCurve === 'below'">（画在曲线<b>下方</b>、不连线）</template>
            </span>
          </span>
          <span class="legend-hint">
            <b>失衡进度</b>（tooltip）＝ 离下一次完整失衡还差多少失衡值：
            没攒满的那一窗<b>不算易伤</b>（易伤只在完整失衡窗里生效），
            所以它是「再加点配置/交互就能到完整下一档」的提示，不是伤害来源。
          </span>
        </div>
        <ChartLegend
          :items="curveLegendItems"
          :color-of="colorOf"
          :is-visible="curveLegend.isVisible"
          :hint="'点图例显隐 · ' + curveCounts.visible + '/' + curveCounts.total"
          show-all
          @toggle="curveLegend.toggle"
          @show-all="curveLegend.showAll"
        />
      </div>
    </n-card>

    <!-- 关键变化板块：难度爬升时「多了一次什么」（用户 2026-09-10 口径） -->
    <n-card v-if="curveData" size="small" :bordered="true" class="detail-card">
      <template #header>关键变化（{{ curveJumpRows.length }} 处跃迁）</template>
      <div class="compare-note">
        只列<b>Δ ≥ 1 量级</b>的跃迁，并按<b>方向分列</b>：<b>「变多」</b>= 多放一次大招/强特/连携、多一次失衡/紊乱/乱流、
        角色专属次数（如克拉蕾·毁伤触发、希希芙·蛇影层数来源）；<b>「变少」</b>= 同一步被挤掉的次数（多在交互重分配时出现）。
        <b>「变少」也可能单独成行</b>：整档只有变少的那些步同样列出来，但<b>不在图上标注</b>（图上只认变多）。
        次数一律<b>整数化</b>（小数级细节悬停单元格看原始区间；+0.1 这类微调不列）；<b>「时间 / 备注」</b>列单独放
        <b>秒量</b>（合轴节省，单位 s）与<b>难度回落</b>标注（回退 = 白拿的优化，图上那段画虚线）。
        <b>「失衡（连续·完整窗）」</b>列 = 这一档<b>连续失衡</b>口径的<b>已完整 N 次</b>；有台阶写 <code>完整 2→3 ▲</code>、
        <b>变少也如实写 `▼`</b>（悬停给出「距下一次完整失衡还差多少失衡值 / 进度」）。
        <b>⚠ 为什么难度提高、次数（含完整窗）反而会降</b>：② 那一档是<b>「轴成立」的台阶</b>——轴一旦成立，
        引擎会把资源（喧响/能量）与时间账按<b>轴内块</b>重排，轴外那些低效动作会被挤掉 ⇒
        <b>强特 / 完整失衡窗这类计数可能比上一档少</b>；交互取最优（joint）本身也会按伤害边际砍低效交互。
        这是<b>引擎实况</b>（同类现象已登记：解锁失衡次数时命座读数可能非单调），不是显示问题。
        <b>点任意一行（或行尾「资源池」）即可展开这一档的细致资源池</b>——与点曲线上的点是同一条链。
        曲线上更细的每档明细，鼠标放到曲线点上可在 tooltip 里看<b>全部</b>增量。
        「伤害归因（相对上一档）」列 = <b>本档伤害 − 上一档伤害</b>的精确拆分：先列涨得最多的来源，「挤掉」= 跌得最多的，
        「其余」= 剩下全部，三段合计 ≡「伤害」列下方的 Δ。
        <b>「挤掉」来自交互重分配，不是合轴吸收</b>：两个旋钮要分开看——
        <b>合轴吸收（时间旋钮）不会少打</b>，它是<b>提高队友合轴率、让多余的招式不再被截断而是正确打出来</b>
        （实测只抬吸收：伤害大涨、合轴节省 0 → 70s 量级、弃轴转为不弃轴，真少打 ≈ 0）；
        <b>交互取最优（操作旋钮）</b>才会减少低效交互——它按伤害边际重排「哪些招式值得打」，
        被砍掉的是性价比低的那部分（实测大招/紊乱各减，同时强特/角色专属资源增）。
        所以每一点都是<b>有涨有跌、净额为正</b>。
      </div>
      <ChartTable :columns="curveJumpTableColumns" table-class="detail-table chart-table-nowrap chart-table-jumps" align="right" dense>
            <tr v-for="r in curveJumpRows" :key="r.key" :class="{ 'jump-row-open': isPoolOpen(r) }" @click="openRowPool(r)">
              <td class="td-team" :style="{ color: r.color }">{{ r.team }}</td>
              <td>{{ fmt(r.cost, 0) }} 点</td>
              <td class="td-detail">{{ pointLabel(r.point) }}</td>
              <td class="td-detail" :title="r.stunTitle">{{ r.stunText }}</td>
              <td class="td-detail" :title="r.upTitle"><div class="cell-clamp">{{ r.upText }}</div></td>
              <td class="td-detail" :title="r.downTitle"><div class="cell-clamp curve-neg">{{ r.downText }}</div></td>
              <td class="td-detail"><div class="cell-clamp">{{ r.noteText }}</div></td>
              <td>
                {{ compact(r.dmg) }}
                <div class="td-standard">{{ signedDmg(r.attr.totalDelta) }}（{{ fmt(r.ratio, 1) }}%）</div>
              </td>
              <td class="td-detail">
                <div class="cell-clamp">
                  {{ r.attr.top.map(c => `${c.label} ${signedDmg(c.delta)}`).join('、') || '（无正贡献）' }}
                  <div v-if="r.attr.squeezed.length > 0" class="curve-neg">
                    挤掉：{{ r.attr.squeezed.map(c => `${c.label} ${signedDmg(c.delta)}`).join('、') }}
                  </div>
                  <div v-if="Math.abs(r.attr.restDelta) > 1" class="td-standard">其余 {{ signedDmg(r.attr.restDelta) }}</div>
                </div>
              </td>
              <td>
                <n-button v-if="r.canOpen" size="tiny" quaternary @click.stop="openRowPool(r)">资源池</n-button>
                <span v-else class="td-muted">—</span>
              </td>
            </tr>
            <tr v-if="curveJumpRows.length === 0">
              <td colspan="10" class="td-detail">
                本次曲线没有任何 |Δ| ≥ 1 的次数变化：要么该队已饱和，要么爬升只带来小数级微调
                （点曲线上的点、或看下方「截断提醒」，仍可展开每一档的资源池）。
              </td>
            </tr>
      </ChartTable>
    </n-card>

    <!-- 截断提醒板块：交互被砍的档，「要达到手填的交互要求至少需要多少难度」（用户 2026-10-06 口径） -->
    <n-card v-if="curveData" size="small" :bordered="true" class="detail-card">
      <template #header>截断提醒（{{ curveTruncRows.length }} 档交互被砍，不含全关起点）</template>
      <div class="compare-note">
        只列<b>交互被砍</b>的爬梯档（本档配置的 N 次 → 实打少于 N，<b>或</b>时间线截断 &gt; 1s）：引擎在装不下时会
        <b>降配缩交互</b>或<b>砍招式行</b>（时间截断），两种都让这一档打不出它配置的次数。
        <b>全关起点不进表</b>：它是曲线的基准（杠杆全关 + 预设声明的交互），不是往上爬的某一档，与爬梯档没有可比性。
        「达标所需难度」= <b>沿这条曲线继续往上爬，第一个能把这 N 次真打出来的档的操作难度</b>；
        <b>曲线内无法达到</b> = 整条曲线都兑现不了这个要求（面板同时给出曲线最多能打到几次，不编造数字）。
        ⚠ 这是<b>提示不是保证</b>：它说的是「这条曲线自己的档位里有没有达标档」，不代表那个难度一定打得出来
        （x 不单调，详见上方口径说明）。
      </div>
      <ChartTable :columns="curveTruncTableColumns" table-class="detail-table chart-table-nowrap" align="right" dense>
            <tr v-for="r in curveTruncRows" :key="r.key">
              <td class="td-team" :style="{ color: r.color }">{{ r.team }}</td>
              <td>{{ fmt(r.cost, 0) }} 点</td>
              <td class="td-detail">{{ pointLabel(r.point) }}</td>
              <td>{{ cntNum(r.hint.filled) }} → {{ cntNum(r.hint.played) }}</td>
              <td class="curve-neg">
                少 {{ cntNum(r.hint.cut) }} 次<template v-if="r.hint.overflow > 1"><br>截断 {{ fmt(r.hint.overflow, 1) }}s</template>
              </td>
              <td>
                <template v-if="r.hint.neededX !== null">≈ {{ fmt(r.hint.neededX, 0) }} 点</template>
                <template v-else><span class="curve-neg">曲线内无法达到</span><div class="td-standard">最多 {{ cntNum(r.hint.maxPlayed ?? 0) }} 次</div></template>
              </td>
              <td>
                <n-button v-if="r.canOpen" size="tiny" quaternary @click="openRowPool(r)">资源池</n-button>
                <span v-else class="td-muted">—</span>
              </td>
            </tr>
            <tr v-for="b in curveTruncBaseOnly" :key="b.key">
              <td class="td-team" :style="{ color: b.color }">{{ b.team }}</td>
              <td colspan="6" class="td-detail">
                只有全关起点被砍（本档交互 {{ cntNum(b.hint.filled) }} → 实打 {{ cntNum(b.hint.played) }} 次<template v-if="b.hint.overflow > 1">，截断 {{ fmt(b.hint.overflow, 1) }}s</template>）：
                起点是曲线基准、不进表；往上爬的各档都足量交付本档配置的交互，没有可对照的被砍档。
              </td>
            </tr>
            <tr v-if="curveTruncRows.length === 0 && curveTruncBaseOnly.length === 0">
              <td colspan="7" class="td-detail">
                本次曲线每一档的交互都足量交付（没有降配缩交互、也没有时间截断）——每一档配置的交互次数都打出来了。
              </td>
            </tr>
      </ChartTable>
    </n-card>

    <!-- 三种模式共用同一资源池/局部编辑器；由页面壳插在这里保持原 DOM 顺序。 -->
    <slot />

    <!-- 曲线摘要表：难易强度对比看这几列 -->
    <n-card v-if="curveData" size="small" :bordered="true" class="detail-card">
      <template #header>
        曲线摘要（{{ curveData.series.length }} 条道可见<template v-if="curveRowsStale"> · <span style="color: var(--c-warning)">环境设置已改，需重算</span></template>）
      </template>
      <ChartTable :columns="curveSummaryColumns" table-class="detail-table chart-table-nowrap" align="right" dense>
            <tr v-for="s in curveData.series" :key="s.laneKey" :class="{ 'curve-flat': s.flat }">
              <td class="td-team" :style="{ color: colorOf(s.presetId) }">{{ s.name }}</td>
              <td v-if="curveRowsHavePeriod" class="td-muted">{{ s.periodLabel || '—' }}</td>
              <td v-if="curveRowsHavePeriod" class="td-muted">{{ (s.hp / 1e6).toFixed(0) }}M</td>
              <td>{{ compact(s.base) }}</td>
              <td>{{ compact(s.final) }}</td>
              <td :class="{ kill: s.gainPct > 0 }">+{{ fmt(s.gainPct, 1) }}%</td>
              <td>{{ fmt(s.gainX, 2) }}×</td>
              <td>{{ fmt(s.totalCost, 0) }} 点</td>
              <td>{{ fmt(s.slope, 1) }}%/点</td>
              <td class="td-detail"><div class="cell-clamp">{{ s.flat ? '无优化空间' : s.steps.map(pointLabel).join(' → ') }}</div></td>
              <td class="td-detail"><div class="cell-clamp">{{ axisColumnText(s) }}</div></td>
              <td v-if="curveHasLimitPoints" class="td-detail">
                <div class="cell-clamp">
                  <template v-if="s.limitPoint">
                    <!-- 极限点（用户口径 2026-10-14「自动上调合轴率只为算一个特殊值」）：
                         达成 ⇒ 报「吸收率 / 杠杆 / 伤害」；未达成 ⇒ 如实说「最多推到 N」。 -->
                    <template v-if="s.limitPoint.found">
                      {{ s.limitPoint.name }}：吸收 {{ (s.limitPoint.absorb! * 100).toFixed(0) }}%
                      <template v-if="Object.keys(s.limitPoint.levers).length > 0">、{{ limitLeverText(s.limitPoint.levers) }}</template>
                      → {{ compact(s.limitPoint.dmg ?? 0) }}
                    </template>
                    <template v-else>{{ s.limitPoint.name }}：最高 {{ s.limitPoint.bestTarget }}/{{ s.limitPoint.targetValue }}（未达成）</template>
                  </template>
                  <template v-else>—</template>
                </div>
              </td>
              <td v-if="curveHasAltPoints" class="td-detail">
                <div class="cell-clamp">
                  <template v-if="s.altPoints.length > 0">
                    <!-- 曲线外补充点（「同 x 不同 y」）：名称 + 与 ④ 的伤害差 -->
                    <span v-for="(a, ai) in s.altPoints" :key="a.id">
                      <template v-if="ai > 0">、</template>
                      {{ a.name }} {{ signedDmg(a.gainVsCurve) }}
                    </span>
                  </template>
                  <template v-else>—</template>
                </div>
              </td>
            </tr>
      </ChartTable>
    </n-card>
</template>

<script setup lang="ts">
import { NButton, NCard, NRadioButton, NRadioGroup, NSelect } from 'naive-ui'
import DifficultyCurve3DChart from '@/components/charts/DifficultyCurve3DChart.vue'
import ChartLegend from '@/components/charts/ChartLegend.vue'
import ChartTable from '@/components/charts/ChartTable.vue'
import type { CurveDatum } from '@/composables/difficultyCurve'
import type { TeamCompareController } from './controller'

const props = defineProps<{ c: TeamCompareController['curve'] }>()
const {
  axisColumnText,
  axisLegend,
  bossHpCurve,
  canInspectPoint,
  chart3dLanes,
  cntNum,
  colorOf,
  compact,
  copyCurveContext,
  crossPath,
  curveContextCopied,
  curveContextText,
  curveCounts,
  curveData,
  curveEnv,
  curveHasAltPoints,
  curveHasLimitPoints,
  curveHover,
  curveHoverPt,
  curveHoverTips,
  curveJumpRows,
  curveJumpTableColumns,
  curveLegend,
  curveLegendItems,
  curveModifiedMarker,
  curveRowsHavePeriod,
  curveRowsStale,
  curveSeriesPx,
  curveSummaryColumns,
  curveTruncBaseOnly,
  curveTruncRows,
  curveTruncTableColumns,
  curveTtH,
  curveTtW,
  curveTtX,
  curveTtY,
  curveView,
  curveViewport,
  curveXOf,
  curveXTicks,
  curveYOf,
  curveYTicks,
  curveZAbsMax,
  curveZMode,
  cutHover,
  dotPath,
  fmt,
  halfPath,
  inspectCurvePoint,
  isPoolOpen,
  limitLeverText,
  modifiedDiamondPath,
  noAxisVulnShare,
  onCurve3dPick,
  openRowPool,
  padL,
  padT,
  plotH,
  plotW,
  pointLabel,
  selectedBoss,
  selectedPhase,
  setVersionOverride,
  signedDmg,
  slotName,
  versionAxis,
  versionOverrides,
  versionSlotOptions,
  viewBox,
} = props.c
</script>

<style scoped>
.scatter-dot { cursor: pointer; }
/* hover 是读数层，不得盖住来源点并吞掉真实 mousedown/mouseup。 */
.chart-hover-layer,
.curve-decoration,
.curve-noaxis-seg,
.curve-noaxis-dot,
.point-modified-marker { pointer-events: none; }
.point-modified-link { stroke: var(--app-accent-gold); stroke-width: 1.5; stroke-dasharray: 3,2; }
.point-modified-diamond { fill: var(--app-accent-gold); stroke: var(--app-tooltip-bg); stroke-width: 1.5; }
</style>
<style scoped src="../comparePage/team-compare-page.css"></style>
