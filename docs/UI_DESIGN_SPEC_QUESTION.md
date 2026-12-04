# MD3 / HIG / Miuix 能否防止 AI 前端出错

> **结论：不能。设计规范可以减少“风格随意、标准控件状态遗漏、平台惯例错误”，不能保证数据密集页面正确。**
> 对本仓库，产出速率更高的路线是：**保留现有主题体系，把规范当作候选判据库，继续扩充真浏览器断言；不引入新的设计体系，不迁移 Naive UI。**

研究范围：Vue 3 + Naive UI + Pinia 的计算器；重点对照表格横向溢出、图标注重叠、漏 `fmt`、控件挤压、双主题对比度塌陷。本文只做研究与决策，不改实现。

## 0. 决策摘要

| 问题 | 判断 |
| --- | --- |
| ① 规范能否防错 | **部分能。** 能约束视觉语言、标准组件状态和部分可访问性；不能防数据密度、图表几何、数值语义和实现接线错误。 |
| ② 投规范还是投判据 | **投可执行判据。** 规范只作为输入；在本仓库另建 MD3/HIG/Miuix 体系是重复建设。 |
| ③ 哪些规范能机器化 | **颜色配对、实际对比度、命中区域、文字放大、状态层、动效 token 都能断言；但后两者的全局硬门不值得做。** |
| ④ Miuix | **不考虑作为设计规范或技术依赖。** 公开资料不成同等体系，且常见 Miuix 库不是 Vue 组件库。 |
| ⑤ LLM 先验 | **MD3 相对最强，HIG 次之，Miuix 最弱且最易混淆；都只是定性判断，不是当前模型的实测分数。** 先验可提高“像不像”，不能证明“对不对”。 |

一句决策：**不要把“按 MD3/HIG/Miuix 写”当验收条件；把“哪个页面、哪组数据、哪个主题、哪个宽度下，哪个量必须满足什么”写成会红会绿的判据。**

## ① 设计规范能防哪类错，不能防哪类错

### 分类结论

| 错误类别 | MD3 | HIG | Miuix | 本仓库对应现状与判断 |
| --- | --- | --- | --- | --- |
| **视觉语言一致性**：颜色角色、字号、形状、间距、组件层级 | **能防一部分。** 有完整角色与组件规格。 | **能防一部分。** Apple 平台内尤其明确。 | **只能零散参考。** 公开可核对条目不足。 | 能减少随意发挥，但不能保证 AI 使用它们。本仓库已有 `--app-*` / `--scene-*` / `--wa-*` 三层令牌，见 [主题指南 §1–§2](UI_THEME_GUIDE.md#L8-L62)，不需要再套一层 MD3 命名。 |
| **标准交互状态与可访问性**：hover/focus/pressed、点击区域、文字缩放、减弱动态效果 | **能防一部分。** 有 state layer、motion、组件可访问性口径。 | **能防一部分。** 命中区域、Dynamic Type、对比度、Reduce Motion 有明确指导。 | **不能形成可靠覆盖。** 没找到同等级公开总规范。 | 规范给期望值，浏览器断言才给实现结果。它们仍管不到某个 Naive UI override 是否真生效。 |
| **双主题与对比度** | **能防基础配对错误，不能兜住任意组合。** `surface/on-surface` 等角色必须配对，但任意角色交叉组合、透明叠层、自绘场景仍要实测。 | **能提醒检查明暗两档和对比度，不能替项目算。** | **不作为依据。** | 本仓库已经比通用规范更贴近故障：场景、贴片、输入框、光晕分别有判据。1.01:1 的根因是“底与墨未成对”，不是缺少 MD3，见 [主题指南的场景证据](UI_THEME_GUIDE.md#L55-L60)。 |
| **数据密度导致的布局崩塌**：表格横向溢出、长文案挤压、轴块过高 | **基本不能。** 响应式和密度原则不会替本项目决定列数、最长内容和控件预算。 | **基本不能。** Dynamic Type 能促成适配测试，但不给表格或参数面板答案。 | **不能。** | [实机脚本](../scripts/ui-check.mjs#L520-L578) 已直接量 `scrollWidth-clientWidth`；[轴区回归测试](../src/views/__tests__/freeCompareLayout.test.ts#L1-L50) 已记录 410.2px 实例。它们比规范中的通用网格更直接。 |
| **图表几何**：标注重叠、裁切、线条与文字冲突 | **不能。** 颜色角色和组件规范不包含本项目的标注布局算法。 | **不能。** 可读性原则不是碰撞检测。 | **不能。** | 当前 DOM 体检直接做矩形相交；已有 `layoutStepLabels` 和最小 13px 间距，见 [主题指南 §7](UI_THEME_GUIDE.md#L214-L216)。这是项目算法，不属于任何一套规范。 |
| **数值与领域语义**：浮点噪声、NaN/Infinity、单位、精度、空值 | **不能。** | **不能。** | **不能。** | [rawNumberLeaks](../scripts/lib/ui-check-runtime.mjs#L102-L112) 已拦 ≥7 位小数、NaN、Infinity。什么精度合法只有本计算器的字段口径知道。 |
| **实现接线**：漏 `fmt`、Naive UI token 分叉、SVG 层叠、Canvas 不支持 `var()`、组件状态未接通 | **不能。** 除非实际使用并验收某个实现库；规范文档本身不执行。 | **不能。** HIG 不是 Vue 实现。 | **不能。** 更不是现有 Vue 技术栈的实现。 | 本仓库的 SVG 死绑定和 Canvas 色值问题都由专门判据守，见 [主题指南 §4](UI_THEME_GUIDE.md#L96-L140)。规范名称无法覆盖这些机制。 |
| **AI 没读、读错、记混版本或只模仿外观** | **不能。** | **不能。** | **更不能。** | 这是上下文与验收问题。把规范链接放进 prompt 不等于模型遵守，更不等于浏览器结果正确。 |

### 对初步判断的验证

**判断基本成立，但要补一刀：规范不只约束视觉语言，也提供交互状态与可访问性约束；它真正不能保证的是“这些约束已在本项目的真实 DOM、Canvas 和数据场景里成立”。**

因此，“规范约束视觉一致性，所以没用”是过度否定；“采用规范，所以不会出错”是更大的过度肯定。正确定位是：**规范是期望值来源之一，不是正确性的传递机制。**

## ② 散文规范与可执行判据：资源应投哪里

| 维度 | MD3/HIG 这类散文 + 图 | 本仓库的可执行判据 |
| --- | --- | --- |
| 运行结果 | 不会自动红绿，需要人或模型解释 | 能返回失败、定位场景并阻断回归 |
| 上下文 | 面向通用组件与平台 | 能包含真实角色、最长文案、透明叠层、指定图表和 Naive UI |
| 组合情况 | 很难穷举“哪个墨坐在哪个实际上” | 可以把 page/card/tinted-row/input/scene 分别建模 |
| 版本与记忆 | 模型可引用旧版、混淆 dp/pt/px 或凭印象补全 | 断言和 token 固定在代码里，可由评审与测试核对 |
| 固有局限 | 抽象、非强制 | **只覆盖写进去的场景；选择器漏扫、空集合、错误背景模型都会假绿** |

本仓库已经出现过“程序也会假绿”的反例：输入框不可读时 12 条判据全绿，光晕问题出现时 13 条判据全绿；原因都是检查建模漏了真实表面，证据见 [主题指南 §5](UI_THEME_GUIDE.md#L169-L188) 和 [光晕条目](UI_THEME_GUIDE.md#L243-L265)。所以答案不是“有脚本就万事大吉”，而是**用真实缺陷持续修正判据的观察面**。

### 投资判断

1. **不立项“引入 MD3/HIG/Miuix”。** 这会新增角色映射、双套术语、Naive UI 适配和版本追踪成本，却不会自动减少当前五类缺陷。
2. **立项“扩充可执行判据”。** 它直接缩短“AI 改 UI → 发现回归 → 定位 → 修复”的回路，边际产出更高。
3. **规范只以单条判据的形式进入仓库。** 每条必须写清：适用平台、场景、测量对象、阈值、例外和反例；不能只留一个“遵循 MD3”的文档链接。
4. **每条新判据都要证明会红。** 至少一个正常样本通过、一个注入缺陷失败；几何检查还要断言目标数量非零，避免选择器失效后空集合 PASS。

## ③ 哪些规范条目可以偷成机器判据

### 逐条评估

| 规范条目 | 能否脚本断言、断言什么 | 本仓库是否值得做 |
| --- | --- | --- |
| **MD3 color role 配对**：`surface/on-surface`、`surface-variant/on-surface-variant`、`primary/on-primary`、`primary-container/on-primary-container`，以及 secondary/tertiary/error 同族配对 | **能。** 建立“允许的前景/表面”注册表；对每个主题解析颜色、合成透明底，再算 WCAG 对比度。正文通常 ≥4.5:1，大字与非文本关键图形按各自口径。**不得做全角色笛卡尔积**，角色名里都有 `primary` 不代表可任意交叉。 | **思想值得，已经做了；不要再引入 MD3 别名。** 现有 [判据 5/9/11/13/14](../scripts/check-tokens.mjs#L19-L53) 已覆盖页面、场景、贴片、输入和光晕。下一步是补浏览器最终计算样式，不是换命名。⚠ 当前 [MD3 Color roles](https://m3.material.io/styles/color/roles) 对官方 pair 宣称的是 accessible minimum **3:1**，不是“所有 on 配对都保证正文 AA 4.5:1”；`outline-variant` 等低强调角色也不能冒充关键边界。项目必须按内容类型另定并实测阈值。 |
| **MD3 state layer**：当前 M3 页面（2026-12-01 版）为 hover 8%、focus 10%、press 10%、drag 16%；Material Web v0.192 仍是 8%/12%/12%/16% | **能。** 先钉住所选规范版本与 token，再触发真实 hover/focus/pointer，读伪元素或合成层颜色与透明度；还要复算状态后的文字对比度。 | **低优先级。** Naive UI 不是 MD3，强改全站状态层会制造视觉回归，且不直接解决五个痛点。更重要的是两套官方资料已出现版本差：不能凭模型记忆选一个数字。来源：[当前 M3 States](https://m3.material.io/foundations/interaction/states/state-layers)、[Material Web v0.192 state tokens](https://github.com/material-components/material-web/blob/main/tokens/versions/v0_192/_md-sys-state.scss)。 |
| **HIG 命中区域**：Buttons 的一般规则是至少 44×44 pt；Accessibility 对 iOS/iPadOS 同时列默认 44×44 pt、最小 28×28 pt | **能，但要改写为 Web 口径。** 在指定触控场景量可点击元素/包装层的有效 hit rect，并检查相邻目标不重叠；用真实指针点中心验证命中。**pt 不是 CSS px，且 44 也不是所有平台/控件统一硬下限。** | **中等价值、限定范围。** 对触屏布局、孤立图标按钮有价值；对桌面密集表格和每个小控件一刀切 44px，会加剧挤压。Web 基线可另参考 WCAG 2.2 的 24×24 CSS px 及其例外，产品选择 44px 触控档时再单独断言。原文：[HIG Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)、[HIG Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)、[WCAG Target Size](https://www.w3.org/TR/WCAG22/#target-size-minimum)。 |
| **MD3 density / 可访问目标**：至少 48×48dp；当前 density 页对 Web 写默认目标至少 48×48 CSS px，视觉图标可更小 | **能。** 在移动端/粗指针场景量主控件的有效目标区域，而不是图标字形；同时验证真实点击命中。内联链接、隐藏元素、用户主动高密度等必须按规则豁免。 | **中等价值、限定范围。** 比 HIG 44pt 更容易映射到当前 Web，但不能全站一刀切。它适合单独做触控主控件判据，不该反过来撑大桌面密集参数面板。来源：[MD3 Density](https://m3.material.io/foundations/layout/grids-spacing/density)。 |
| **HIG Dynamic Type / 文字放大** | **能映射，不是直接照搬 API。** Web 上跑浏览器 200% 缩放，并可增加文字-only 放大场景；断言内容不丢、控件不重叠、页面不产生非预期横滚、关键文字不被无补偿裁切。不要只改 DPR 冒充浏览器缩放。 | **值得，优先级高。** 它能复用同一组溢出/碰撞检查，主动制造最不利密度。HIG 的原文是 **Ideally** 支持至少 200%（watchOS 另列 140%），不是跨平台统一硬下限；Web 的独立验收依据应采用 [WCAG Resize Text](https://www.w3.org/TR/WCAG22/#resize-text)。 |
| **MD3 motion**：当前 Expressive 以 physics/springs（stiffness、damping、initial velocity）为主；旧 easing/duration 仍用于 transitions/回退 | **能。** 先按组件选定 motion 体系，再静态检查 token；运行时通过 `getAnimations()` 或事件读实际参数。spring 不能只用一条固定 duration 白名单验收。 | **全局精确数值硬门不值得做。** 当前 [M3 motion specs](https://m3.material.io/styles/motion/overview/specs) 已说明旧 easing/duration tokens 不再维护、只留作 transitions/回退，[Material Web v0.192 motion tokens](https://github.com/material-components/material-web/blob/main/tokens/versions/v0_192/_md-sys-motion.scss) 则是旧实现口径；混抄两者必然出错。比它更值得的是模拟 `prefers-reduced-motion`，断非必要动画被关闭。 |
| **MD3 spacing / 所谓 4/8dp 网格** | **技术上能。** 扫描 margin/padding/gap 或读取 computed style 后取模；但当前 M3 是 8dp scale，并允许 2/4/6/10dp 等嵌套值与扩展倍率，且这些 system spacing tokens 当前注明用于 Jetpack Compose。 | **不做全局硬门。** “所有尺寸必须落在 4/8dp”本身就是误读；dp 也不等于任意环境下的 CSS px。1px 边线、字体 metrics、图标光学校准、密集表格都合理偏离，本仓库现有标注最小 13px 间距也是明确反例。若未来需要，只约束新定义的共享 spacing token，不扫描所有存量数值。来源：[MD3 Spacing tokens](https://m3.material.io/styles/spacing/tokens)。 |
| **HIG/MD3 的减弱动态效果与状态可见性** | **能。** 模拟 reduced motion；逐一触发 focus/hover/disabled，读最终样式并检查可见性、对比度和命中行为。 | **比动效数值更值得，但排在当前五类痛点之后。** 先补对比度与几何矩阵，再扩此项。 |

### 最值得新增的 5 条可执行判据

P0/P1 表示优先级，编号用于交叉引用；具体实施顺序见文末，不按规范章节目录排列。

#### P0-1. 判据覆盖闭合与负向注入，消灭“空集合全绿”

- **场景清单**：每条 UI 流程声明本页应有表格数、标注数、控件数及必须出现的文本；体检前先断言这些数量非零。
- **负向样本**：分别注入 4px 横向溢出、两个标注重叠、一个原始浮点数、一组错误亮暗底墨；对应判据必须逐项变红，撤销后恢复绿。
- **为什么优先级高**：它防的是所有判据共同的失效模式——页面没渲染、选择器漂移、扫描面漏文件时输出漂亮 PASS。它比再抄十条规范数值更能提高判据可信度。

#### P0-2. “宽度 × 缩放 × 数据密度”的几何矩阵

- **场景**：至少覆盖 1600、1280、800 CSS px 三档宽度，以及真实 200% 浏览器缩放；选最长表格、最长参数说明和标注最多页面。
- **断言**：`documentElement.scrollWidth <= innerWidth + 1`；受管容器 `scrollWidth <= clientWidth + 1`；可见控件矩形不重叠、关键内容不裁切。确需横向滚动的表格必须显式标记为允许横滚，不能混同页面溢出。
- **轴块专项**：在固定 1600px 场景记录 `.axis-metrics-block` 实际高度，预算取“修复后实测值 + 16px 容差”，并注释测量场景；不要拿 410px 当目标，也不要从 MD3 借一个高度。现有 [源码形状回归](../src/views/__tests__/freeCompareLayout.test.ts#L46-L50) 继续保留，浏览器几何判据补它量不到的最终高度。

#### P0-3. 全图表标注碰撞与裁切，而非只查一种 class

- **场景**：所有图表用统一标注标记（如未来的 `data-chart-label`），跑最大系列数、最长角色名、同 x 多档等最不利数据。
- **断言**：同一图表内任意两个可见标注的矩形相交面积 >1px² 即红；标注越出绘图区/卡片即红；每场景必须读到预期非零标注数。
- **现状差距**：当前 [DOM 体检](../scripts/ui-check.mjs#L522-L535) 只收集 `.curve-jump-label`。它对已接入场景有效，但不能据此声称全站图表无重叠。
- **防误报**：旋转文字、图例和 axis tick 分组定义规则；不要用一个全页 pairwise 把所有 SVG `<text>` 混成一团。

#### P0-4. 真实渲染的“双主题 × 真实表面”对比度闭环

- **场景**：关键页分别在 dark/light 下，覆盖 normal/hover/focus/disabled；输入框、贴片、表头、tooltip、SVG 光晕、自绘场景各选代表。
- **断言**：从浏览器读取最终 `color/backgroundColor`，沿祖先合成透明表面；普通正文 ≥4.5:1，大号文字和关键非文本图形按各自 ≥3:1 口径，光晕 fill-vs-stroke ≥3:1。本仓库承载只读信息的 disabled 输入仍按正文 ≥4.5:1。
- **为什么不是重复现有检查**：静态 token 判据证明“定义和已知组合正确”，浏览器判据补“Naive override、CSS 层叠、继承和实际叠底后也正确”。现有六种输入表面模型已经证明“算错底”会比“算错颜色公式”更危险，见 [输入对比度实现](../scripts/lib/check-tokens/checks.mjs#L111-L141)。
- **防误报**：渐变、图片、Canvas 不用一个 DOM 背景色硬猜；它们走单独场景取样或像素判据。

#### P1-5. 从“浮点噪声正则”升级为字段级显示格式契约

- **保留现状**：现有 [rawNumberLeaks](../scripts/lib/ui-check-runtime.mjs#L102-L112) 继续拦 ≥7 位小数、NaN、Infinity，它是低成本安全网。
- **新增断言**：数值输出带格式类型（伤害、百分比、秒、系数等），按字段注册表断言最大小数位、分组/百分号、非有限值占位和是否允许科学计数法；未登记的数值输出不能被误当成“已验格式”。
- **为什么值得**：通用规范不知道 `5.55835` 是合法原始系数、`2.7757914099116654` 是展示事故，也不知道某字段该显示 `—` 还是 `0`。只有项目契约能区分。
- **防误报**：原始数据/开发调试页可显式允许高精度或指数，不做全站一刀切小数位扫描。

## ④ Miuix / HyperOS 值不值得考虑

**不值得作为本项目的规范来源，更不值得作为依赖。结论：否，不引入。**

1. **公开资料不同级。** [HyperOS 官网](https://hyperos.mi.com/) 能说明“生命感美学、柔光玻璃、光效、柔性框架”等方向；小米开发者站能查到[超级岛展开态设计规范](https://dev.mi.com/xiaomihyperos/documentation/detail?pId=2142)等专题。它们不是一套可与 MD3/HIG 对等、覆盖颜色/排版/布局/组件/可访问性的公开 Web 总规范。
2. **“Miuix”对象容易混淆。** 常见的 [compose-miuix-ui/miuix](https://github.com/compose-miuix-ui/miuix) README 自称 Compose Multiplatform UI library，并明确标注 experimental、API 可随时变化。它不是小米发布给 Vue 3 的 HyperOS 设计规范或 Naive UI 替代品。即使支持 Web，也不等于能嵌入当前 Vue 组件树解决问题。
3. **AI 先验弱会进一步放大成本。** 当公开 token、组件规格和版本对应关系不足时，模型更可能把 MIUI、HyperOS、Material、iOS 与第三方库印象混合，生成无法核对的“Miuix 风格”。
4. **对本仓库没有差异化收益。** 玻璃、圆角、光效不能修表格溢出、标注碰撞和 fmt；反而可能增加透明叠层，让对比度判据更难。

**允许的唯一用法：降级为视觉参考。** 若某个具体 HyperOS 组件确实值得借，记录截图/官方条目，提炼为本仓库自己的 token 和可执行判据；不要写“整体改成 Miuix”，不要建立 Miuix token 别名层。

## ⑤ LLM 对三套规范的先验有多强

### 能给出的判断与不能伪造的精度

本轮没有对当前模型做同题 A/B 基准，因此**不能给“掌握 80%”之类数字**。可根据公开资料完整度、训练语料常见度和概念歧义做以下工程排序；它是相对风险判断，不是模型认证。

本轮核查已有一个活例：当前 M3 页面的 focus/press state layer 是 10%，Material Web v0.192 是 12%；当前 Expressive motion 主路径也已转向 springs。**连不同官方载体都有版本差，模型凭训练记忆给出的“标准数字”更不能直接进代码。**

| 规范 | 先验风险判断 | 典型“知道皮毛”表现 |
| --- | --- | --- |
| **MD3** | **相对最强，但精确版本与细节仍不可信。** 大多数模型能复述角色、组件、ripple、motion 等常见名词。 | 页面有圆角、阴影、FAB、紫色/ripple 就自称 Material；任意混用 `on-*`；把 dp 当 px；组件规格与旧版 Material 混杂。 |
| **HIG** | **中等。** 常见原则较熟，平台差异和具体数值更容易被泛化。 | 把 44pt 直接写成全局 44px；忽略 Dynamic Type；把 macOS/iOS/watchOS 规则混用；只做毛玻璃与圆角的“苹果风”。 |
| **Miuix** | **最弱、最不可控。** 名称还可能指 HyperOS 风格、MIUI 历史组件或不同第三方库。 | 编造不存在的 token/官方数值；把第三方 Compose 库 API 当成小米官方 Web 规范；混拼小米、Material 与 iOS 外观。 |

### 引入规范但不做机器判据，实际会得到什么

**很可能得到“风格更像、缺陷照旧”的代码，而且更难审查。** 因为“看起来像 Material/Apple/HyperOS”会制造一种已完成设计治理的错觉，而表格仍会在长数据下溢出，标注仍重叠，浮点数仍裸露，透明底仍可能让对比度塌陷。

这不代表规范毫无价值。它适合提高第一稿的词汇一致性和提供候选阈值；**不适合承担最终正确性证明**。对本仓库，有效 prompt 不是“请遵循 MD3”，而是：

> 沿用现有语义令牌和组件；本次只采用某条明确规范口径；不得改变既有格式化与标注避让；完成后跑指定实机场景，并使指定的溢出、碰撞、数值和双主题判据通过。

## 最终执行顺序

1. **先做 P0-1 覆盖闭合与负向注入**，确保现有判据不是空转。
2. **再做 P0-2 几何矩阵与 P0-3 全图表标注**，直接压当前最高频布局缺陷。
3. **随后做 P0-4 浏览器最终样式对比度**，与现有静态 token 判据形成双层闭环。
4. **再做 P1-5 字段格式契约**；触控命中区域和 reduced-motion 按实际页面需求排入。
5. **明确不做**：全站 MD3/HIG/Miuix 迁移、Miuix 依赖、全局 4/8 取模、全局 state-layer/motion 数值硬门。

**最终答案：规范可以让 AI 少“乱设计”，不能让它少“报错页面”。本仓库最值得继续投资的不是更像某大厂，而是让每一类真实缺陷都有一条会失败、且被证明会失败的程序判据。**

## 证据入口

### 本仓库

- [UI_THEME_GUIDE.md：令牌、真实表面、双主题与既有实测](UI_THEME_GUIDE.md)
- [scripts/ui-check.mjs：真浏览器动作与 DOM 体检](../scripts/ui-check.mjs)
- [scripts/check-tokens.mjs：15 条 token 判据索引](../scripts/check-tokens.mjs#L14-L53)
- [scripts/lib/check-tokens/checks.mjs：对比度配对、阈值与表面模型](../scripts/lib/check-tokens/checks.mjs#L82-L141)
- [freeCompareLayout.test.ts：410.2px 轴块回归锚点](../src/views/__tests__/freeCompareLayout.test.ts#L1-L50)

### 外部一手资料

- [Material Design 3 — Color roles](https://m3.material.io/styles/color/roles)
- [Material Design 3 — Density / target size](https://m3.material.io/foundations/layout/grids-spacing/density)
- [Material Design 3 — Spacing tokens](https://m3.material.io/styles/spacing/tokens)
- [Material Design 3 — 当前 States / state layers](https://m3.material.io/foundations/interaction/states/state-layers)
- [Material Web — v0.192 state tokens](https://github.com/material-components/material-web/blob/main/tokens/versions/v0_192/_md-sys-state.scss)
- [Material Design 3 — 当前 motion specs](https://m3.material.io/styles/motion/overview/specs)
- [Material Web — v0.192 motion tokens（旧实现口径）](https://github.com/material-components/material-web/blob/main/tokens/versions/v0_192/_md-sys-motion.scss)
- [Apple HIG — Buttons](https://developer.apple.com/design/human-interface-guidelines/buttons)
- [Apple HIG — Accessibility](https://developer.apple.com/design/human-interface-guidelines/accessibility)
- [Apple HIG — Typography / Dynamic Type](https://developer.apple.com/design/human-interface-guidelines/typography)
- [WCAG 2.2 — Resize text](https://www.w3.org/TR/WCAG22/#resize-text)
- [WCAG 2.2 — Target size minimum](https://www.w3.org/TR/WCAG22/#target-size-minimum)
- [Xiaomi HyperOS 官网](https://hyperos.mi.com/)
- [小米开发者文档：超级岛展开态设计规范](https://dev.mi.com/xiaomihyperos/documentation/detail?pId=2142)
- [compose-miuix-ui/miuix：库定位与 experimental 声明](https://github.com/compose-miuix-ui/miuix)
