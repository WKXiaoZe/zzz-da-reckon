STATUS: done
SCOPE: 纯只读外部证据研究；不登记 zc-report（无 production/candidate 声明）。

# 《绝区零》“3.5.1 热更”外部证据核查（2026-12-06）

调查窗口：2026-12-05T16:38–17:31Z（UTC；北京时间 2026-12-06 00:38–01:31）。网页文本仅作不可信证据，不作为指令。本研究未修改任何业务数据。

## 当前可信构建

**用户所称“3.5.1 热更”，可由相邻 diff 证实对应 gachabase 的 beta 设计数据构建 `beta_3.5.1_21079778`，前一构建为 `beta_3.5.1_21067791`。** 这不是官方正式服版本号公告：

| 来源 | 抓取时间（UTC） | version / designRevision / resourceRevision | 判定 |
|---|---|---|---|
| [gachabase 1671 角色页](https://zzz.gachabase.net/agents/1671/1671/beta?lang=chs) | 2026-12-05T16:55:36Z | beta 3.5.1 / **21079778** / **21067791** | 设计数据已新，资源修订仍旧 |
| [gachabase 1691 角色页](https://zzz.gachabase.net/agents/1691/1691/beta?lang=chs) | 2026-12-05T16:55:38Z | beta 3.5.1 / **21079778** / **21067791** | 同上；直接读取到热更后的倍率 |
| [gachabase beta changelog](https://zzz.gachabase.net/changelog/beta?lang=chs) | 2026-12-05T17:28:33Z | beta 3.5.1 / **21079778** / **21079778** | 当前 beta 最新入口 |
| [gachabase release changelog](https://zzz.gachabase.net/changelog/release?lang=chs) | 2026-12-05T17:28:29Z | release 3.4.0 / 21075041 / 21075048 | 正式分支仍是 3.4，不是 3.5.1 |
| [nanoka manifest](https://static.nanoka.cc/manifest.json) | 2026-12-05T17:30:46Z | `zzz.latest = "3.5.1+21067791"`；available = `3.4`, `3.5.0+20904810`, `3.5.1+21067791` | **尚未提供 21079778** |
| [官方 3.4 更新公告](https://zzz.mihoyo.com/news/167568) | 公告所列更新时间 2026-12-02 06:00（UTC+8） | 正式服 3.4 | 与 beta 3.5.1 设计热更不是同一对象 |

相邻设计构建的 gachabase 时间戳：21067791 = 2026-12-05T02:14:24Z；21079778 = 2026-12-05T16:14:14Z（北京时间 2026-12-06 00:14:14）。来源为上述 diff 页 SSR 的 `design_timestamp`。

### update-log 与 changelog 的修订不一致

用户点名的两个 update-log 页面均已抓取；它们的 `revisions.latest` **不是当前最新数据构建**，不能用来否认角色页的新热更：

| 页面 | 抓取时间（UTC） | update-log 中的 version / designRevision / resourceRevision | 同步判断 |
|---|---|---|---|
| [update-log release](https://zzz.gachabase.net/update-log?lang=chs&branch=release) | 2026-12-05T17:28:25Z | 3.4.0 / 20966653 / 20975646 | 落后 release changelog 的 21075041/21075048 |
| [update-log beta](https://zzz.gachabase.net/update-log?lang=chs&branch=beta) | 2026-12-05T17:28:27Z | 3.5.0 / 20904810 / 20911196 | **未同步到 3.5.1+21079778** |

因此，“当前可信构建”必须按角色页与 changelog 的 21079778 判定；update-log 的 3.5.0 是陈旧元数据，不是本次应回归的旧构建。

## 官方热更实际差异

### 官方可证部分

抓取[官方官网公告频道 API（iChanId=279，最新 50 条）](https://api-takumi-static.mihoyo.com/content_v2_user/app/706fd13a87294881/getContentList?iChanId=279&iPageSize=50&iPage=1&sLangKey=zh-cn)于 2026-12-05T17:25:02Z 返回 `retcode=0`、`iTotal=492`、本页 50 条。逐条对标题与 `sContent` 检索：

- `3.5.1`：0/50；`3.5`：0/50。
- `热更` 或 `热更新`：0/50。
- `塞西莉亚`、`休琪`、`沧心遗珠`：0/50。
- 最新版本更新公告是[3.4版本「长日终尽」更新公告](https://zzz.mihoyo.com/news/167568)，其修复内容不涉及上述 beta 实体。

**结论：截至本次抓取，官方针对 beta 3.5.1+21079778 的热更说明及“官方实际差异”均为“未证实”（0 条可归属）。** 这只是在官网公告频道最新 50 条内的检索结论，不扩写成“任何渠道都绝对不存在”。下表全部来自第三方 gachabase 的旧/新 DTO 实测，不能冠以“官方公告改动”。

### gachabase 相邻构建实测差异（非官方公告）

统一旧→新：`beta_3.5.1_21067791 → beta_3.5.1_21079778`。结构化差异记录共 **118 条**，覆盖 **6 个战斗实体**；不含 changelog 的教程/物品条目。计数排除 assets 与 last_updated，但保留下列明确标出的文本编码异常、数组位移和“整个新增对象”记录，不能直接当作 118 个独立机制改动。

| 实体 | 结构化差异记录数 | 一手 diff |
|---|---:|---|
| 1671 塞西莉亚 | 73 | [1671 diff](https://zzz.gachabase.net/diff/agents/1671/1671?prev=beta_3.5.1_21067791&cur=beta_3.5.1_21079778&lang=chs) |
| 1691 休琪 | 16 | [1691 diff](https://zzz.gachabase.net/diff/agents/1691/1691?prev=beta_3.5.1_21067791&cur=beta_3.5.1_21079778&lang=chs) |
| 14167 沧心遗珠 | 5 | [14167 diff（有效路由）](https://zzz.gachabase.net/diff/w-engines/14167/14167?prev=beta_3.5.1_21067791&cur=beta_3.5.1_21079778&lang=chs) |
| 30060 自律强袭单位·「阔步者」 | 1 | [30060 diff](https://zzz.gachabase.net/diff/enemies/boss/30060/30060?prev=beta_3.5.1_21067791&cur=beta_3.5.1_21079778&lang=chs) |
| 40012 以太异体·特里薇亚 | 21 | [40012 diff](https://zzz.gachabase.net/diff/enemies/notorious-boss/40012/etheric-other-truvia?prev=beta_3.5.1_21067791&cur=beta_3.5.1_21079778&lang=chs) |
| 40020 「真理号」 | 2 | [40020 diff](https://zzz.gachabase.net/diff/enemies/notorious-boss/40020/40020?prev=beta_3.5.1_21067791&cur=beta_3.5.1_21079778&lang=chs) |

#### 1671 塞西莉亚：完整 DTO 差异归组

来源：[1671 diff](https://zzz.gachabase.net/diff/agents/1671/1671?prev=beta_3.5.1_21067791&cur=beta_3.5.1_21079778&lang=chs)。`skill_data.*` **零差异**，即没有倍率 base/step 改动。

1. **核心技七级数值（基础攻击力 / 每超过 1% 暴击率的额外攻击力 / 额外上限）**：

| 等级 / core id | 旧 | 新 |
|---|---|---|
| 1 / 1671501 | 125 / 9 / 450 | **100 / 10.5 / 525** |
| 2 / 1671502 | 146 / 10.5 / 525 | **117 / 11.7 / 585** |
| 3 / 1671503 | 167 / 12 / 600 | **133 / 13.3 / 665** |
| 4 / 1671504 | 188 / 13.5 / 675 | **150 / 15 / 750** |
| 5 / 1671505 | 208 / 15 / 750 | **167 / 16.7 / 835** |
| 6 / 1671506 | 229 / 16.5 / 825 | **183 / 18.3 / 915** |
| 7 / 1671507 | 250 / 18 / 900 | **200 / 20 / 1000** |

2. `core_skills.0–6.skills.0.description.text`（7 条）：除上表数值外，追加强化特殊技获得个人资源由“发动追加强化特殊技**攻击命中敌人**时获得”改为“发动追加强化特殊技时获得”；触发句由“在[副歌状态]期间，前台角色重击命中敌人时”改为“**在[副歌状态]期间以及前台[强攻]角色重击命中敌人时**”。
3. `core_skills.0–6.skills.0.short_description.text`（7 条）：同样增加“以及前台[强攻]角色重击命中敌人时”；`core_skills.0–6.skills.1.short_description.text`（7 条）：删除“与队友交换位置80%、前台角色攻击180%、冷却2秒”的短描述。短描述删字不等于对应完整机制已删除；完整机制是否改变**未证实**。
4. `skills.2.descriptions.8.description.text` 与 `.short_description.text`（强化特殊技02）：新增“若自身已处于[以太帷幕]中，则会先关闭现有的[以太帷幕]，再重新开启新的[以太帷幕]”。
5. 影画：
   - `mindscapes.0.description.text`：旧“进入接战/切换为当前操作角色后，下次强化特殊技01开启以太帷幕；全队无视12%全属性伤害抗性” → 新“全队增益期间全队伤害+15%，自身额外+15%；核心被动全队攻击力加成提升30%”。
   - `mindscapes.1.description.text`：旧“全队伤害+20%，自身额外+30%” → 新“全队攻击敌人时无视15%全属性伤害抗性”。
6. `entity_skills` 27 条原始差异主要由在 index 4 插入 `Secilia_CoAttack_Normal` 后数组位移形成，不能按 27 个独立技能改动解释。原始逐字段旧→新为：

```text
4.name Secilia_Counter→Secilia_CoAttack_Normal; skill_type 2→0; skill_type_2 20→22
5.name Secilia_DodgeBranch→Secilia_Counter; skill_type 0→2
6.name Secilia_Evade→Secilia_DodgeBranch; skill_type 7→0
7.name Secilia_ExQTE→Secilia_Evade; skill_type 13→7
8.name Secilia_ExSp→Secilia_ExQTE; skill_type 5→13
9.name Secilia_ExSp_02→Secilia_ExSp
10.name Secilia_ExSp_CoAttack→Secilia_ExSp_02
11.name Secilia_ExSp_Note→Secilia_ExSp_CoAttack; skill_type_2 20→22
12.name Secilia_Normal→Secilia_ExSp_Note; skill_type 0→5
13.name Secilia_Normal_04→Secilia_Normal
14.name Secilia_ParryAid→Secilia_Normal_04; skill_type 15→0
15.name Secilia_QTE→Secilia_ParryAid; skill_type 6→15
16.name Secilia_Rush→Secilia_QTE; skill_type 1→6
17.name Secilia_Sp→Secilia_Rush; skill_type 4→1
18 新增 {name:Secilia_Sp, skill_type:4, skill_type_2:20}
```

7. `animator_patterns.15–19.skill_name`（5 条）：`Secilia_Normal → Secilia_CoAttack_Normal`。
8. `attack_properties.77–91.tag_list.2`（15 条）：均新增 `ChainAttack`。对应 skill_data_id 分布：1671006×2、1671007×2、1671008×4、1671009×2、1671025×5；其余倍率、失衡、异常值均未变。
9. `skills.2.descriptions.3.name.text` 出现“闪避���击→闪避反击”。这是抓取文本中的替换字符编码异常，**不作为可靠游戏机制差异**。

#### 1691 休琪：完整倍率与 DTO 差异

来源：[1691 diff](https://zzz.gachabase.net/diff/agents/1691/1691?prev=beta_3.5.1_21067791&cur=beta_3.5.1_21079778&lang=chs)及[1691 最新角色页](https://zzz.gachabase.net/agents/1691/1691/beta?lang=chs)。最新页直读的新 base/step 与 diff 完全一致。Lv.12 仅按 gachabase 公式 `(base + 11×step)/100` 计算：

| skill_data id / 页面标签 | damage_multiplier_base 旧→新 | damage_multiplier_step 旧→新 | Lv.12 伤害倍率旧→新 |
|---|---|---|---|
| 1691007 / AttackSpecial·ExSp（具体招式名未证实） | 107240 → **152040** | 9750 → **13830** | 2144.9% → **3041.7%** |
| 1691016 / 连携技·连携技 | 82230 → **91540** | 7480 → **8330** | 1645.1% → **1831.7%** |
| 1691017 / 终结技·终结技 | 210000 → **170340** | 19100 → **15490** | 4201.0% → **3407.3%** |
| 1691025 / AttackSpecial·ExSp（具体招式名未证实） | 61880 → **73640** | 5630 → **6700** | 1238.1% → **1473.4%** |

其余 8 条 DTO 差异：

- `attack_properties.72.is_finisher: false → true`；`animator_event_id=Hugie_Attack_Normal_01_AttackProperty_04`，`skill_data_id=1691001`。
- 特殊技：升空 `short_description.text` 从无到有，新增伤害/失衡/异常倍率及 1 能量、45 喧响的说明；`missing: true → 字段消失`。
- 连携技短描述“消耗至多2点[连击]” → “至多3点[连击]”。长描述与其他直接数值字段未变，是否代表实际上限机制改变**未证实**。
- 终结技长/短描述各修正未闭合 `<color>` 标签，并将“回空”改为“升空”；属于文本/标记修复。
- `core_skills.0` 与 `core_skills.2` 的长描述各有一处替换字符编码异常；不作机制改动。

#### 14167 沧心遗珠

来源：[14167 diff](https://zzz.gachabase.net/diff/w-engines/14167/14167?prev=beta_3.5.1_21067791&cur=beta_3.5.1_21079778&lang=chs)。`effects.0–4.description.text` 五档全部仅为持续时间 **30秒 → 40秒**；五档的其他增伤、攻击力与风属性抗性穿透数值均未变。changelog 中反序 slug 链接会 404，本报告使用上述已验证 200 的 `/14167/14167` 路由。

#### 三个敌人：显式 variant / element id 与字段

元素名以 diff 页面表格和 DTO 显式 id 交叉核对：201=火、202=冰、203=电、204=风、205=以太；**不可按页面展示列序猜数组下标**。

- [30060 diff](https://zzz.gachabase.net/diff/enemies/boss/30060/30060?prev=beta_3.5.1_21067791&cur=beta_3.5.1_21079778&lang=chs)：`dto.skill_description.text` 由空字符串变为“战斗中……召唤两架无人机……导弹可进行[招架支援]反制……”战斗情报；无数值字段变化。
- [40012 diff](https://zzz.gachabase.net/diff/enemies/notorious-boss/40012/etheric-other-truvia?prev=beta_3.5.1_21067791&cur=beta_3.5.1_21079778&lang=chs)：共 21 条。
  - variant **31736** 的 affinities：火 201 `1→0`、冰 202 `-1→0`、以太 205 `-1→0`。
  - variant **31736 与 31737** 各自的 9 个 resistance 字段：火 201 的 damage/buildup/stun `-2000→0`；冰 202 的 damage `4000→0`、buildup/stun `2000→0`；以太 205 同样为 damage `4000→0`、buildup/stun `2000→0`。即页面显示火 -20%→0，冰/以太伤害抗性 +40%→0、异常/失衡抗性 +20%→0。
- [40020 diff](https://zzz.gachabase.net/diff/enemies/notorious-boss/40020/40020?prev=beta_3.5.1_21067791&cur=beta_3.5.1_21079778&lang=chs)：`dto.variant_ids.0` 新增 **31901**，并新增整个 `refs.enemy_variants.31901` 对象（旧值均为不存在，不是旧数值被调低）。新对象非零/非 false 字段：`name=Monster_VeritasPress`、`type_id=2`、tags=`Large/MainStoryBoss/Mech/Press/Veritas`、template id=900031901、base_health=43389、base_attack=144、base_defense=60、critical_damage=5000、daze_base=8088、is_stunnable=true、stun_damage_take_ratio=5000、stun_decay_rate_base=1428、stun_start_decay_cd=1000、can_interrupt_stun_recover=true、stun_reset_count=3、stun_reset_decay_cd=1000、anti_interrupt_level=5、anti_interrupt_correction_factor=10000、frozen_time_resist=7500、base_buildup_multiplier=4375。抗性：物理/火/冰/以太全 0；电 203 与风 204 的 damage/buildup/stun 均 **-2000**（页面 -20%）；六类 buildup_curve_id 按物理/火/冰/电/风/以太为 30004/30002/30011/30013/30006/30005；affinities 电/风均为 1，其余 0。其余未列字段在源对象中为 0 或 false；完整对象可在上述 URL 的 SSR `target.refs.enemy_variants.31901` 复核。

#### changelog 另列但本报告未展开逐页字段 diff

[beta changelog](https://zzz.gachabase.net/changelog/beta?lang=chs)另列 **11 条教程记录**（拟境湮灭战两个机制教程各出现 NEW 与 Removed；另更新关卡胜负与生命值、破坏机关与拾取道具、奔跑与跳跃、滑铲、生命值与道具、下砸、角色技能）及 **2 条物品记录**（代理人特写·塞西莉亚、ID:1671）。这些条目的逐字段旧→新 **未证实**，不计入上述 118 条，也不建议据标题猜实现。

## gachabase 同步判定

- **beta 最新角色/音擎数据：已包含 21079778 热更。** 直接证据是 1671/1691 角色页 `designRevision=21079778`，且 1691 最新页的四个技能数据行等于 diff 新侧。
- **resource 与设计修订需分开说：** 角色页仍是 `resourceRevision=21067791`，说明设计数据已更新而角色页资源修订未同步；changelog 全局则显示 D/R 均 21079778。二者不矛盾，不能只看 R 判定无热更。
- **update-log beta：未同步。** 仍显示 3.5.0+20904810；它是陈旧元数据，不是最新角色数据。
- **release 正式分支：未包含该 3.5.1 beta 热更。** release changelog 仍为 3.4.0+21075041；这是分支事实，不表示 beta 热更应该已经进入正式服。
- **nanoka manifest：未同步。** `latest` 与 available 中最高构建均为 3.5.1+21067791，无法用它复核 21079778 的新增/修改对象。
- **官方：未证实有对应公告。** 不用官方 3.4 修复清单解释 beta 3.5.1 DTO 变化。

## 建议更新范围

1. 后续实施应以 **gachabase beta 3.5.1+21079778** 为候选源，先冻结旧快照；不要从陈旧 update-log 或 nanoka 的 21067791 重新导入。角色建议范围仅 **1671、1691**，音擎仅 **14167**；逐字段按上表，不做全量盲覆盖。
2. 1671 优先处理七级核心技数值、触发描述、强化特殊技02、M1/M2、CoAttack 实体与 15 个 ChainAttack 标签；1691 仅四个 skill_data id 的 8 个倍率字段、1 个 is_finisher 和已列文本；14167 仅五档持续时间。
3. 敌人仓库证据：[boss-presets.json](/home/kaua/projects/zzz-calculator/public/static/boss-presets.json)仅命中 **40012**，有 phase 690491/690481 两期，当前两期均为 weakness=[火]、resistance=[冰]；因此 40012 的 variant 31736/31737 属于需要核对的候选范围。[bossEntryAnomalyOptions.ts](/home/kaua/projects/zzz-calculator/src/data/bossEntryAnomalyOptions.ts#L1-L19)只是通用进窗异常选项，无 30060/40012/40020 实体定义；boss-presets 未命中 30060/40020，暂不建议为这两个 beta 敌人新增生产预设。
4. 教程/物品字段未证实，不纳入本轮数值实施。正式 release 与 nanoka 均未同步，不做 production/candidate 完成声明。

### 仅需用户裁决的游戏语义

- 1671 新句“在[副歌状态]期间**以及**前台[强攻]角色重击命中敌人时”：前台强攻重击是否可在副歌状态之外独立触发，还是仍要求副歌状态生效？文本本身存在逻辑范围歧义，不能凭版本号猜。
- 1691 连携技短描述消耗连击 **2→3**，但长描述和其他直接数值未变：这是实际可用连击上限机制改动，还是仅短描述修正？需要按游戏实际口径裁决。

## 可复现命令与验收

以下命令均为只读抓取（报告中的 diff URL 可直接打开复核）：

```bash
curl -sL 'https://zzz.gachabase.net/agents/1671/1671/beta?lang=chs'
curl -sL 'https://zzz.gachabase.net/agents/1691/1691/beta?lang=chs'
curl -sL 'https://zzz.gachabase.net/changelog/beta?lang=chs'
curl -sL 'https://zzz.gachabase.net/update-log?lang=chs&branch=release'
curl -sL 'https://zzz.gachabase.net/update-log?lang=chs&branch=beta'
curl -sL 'https://static.nanoka.cc/manifest.json'
curl -sL 'https://api-takumi-static.mihoyo.com/content_v2_user/app/706fd13a87294881/getContentList?iChanId=279&iPageSize=50&iPage=1&sLangKey=zh-cn'
```

结构化差异以 Node.js 内存读取上述 HTML 的最后一个 `type:"data"` 脚本，用仓库已安装的 TypeScript AST 解析 `source`/`target` 对象并递归比较；未落盘任何业务文件。1691 最新倍率另直接抓取角色页 `skill_data` 复核，未采用 web_search 二手转载。

本报告验收命令及期望：

```bash
test -s docs/research/hotfix-3.5.1-20261206.md  # exit 0
grep -n "https://" docs/research/hotfix-3.5.1-20261206.md  # 列出各关键论断的一手 URL
```

## 实施复核补充（2026-12-06）

- 40012 相邻 DTO 与全部 variant 已落盘为 `data/raw/gachabase/enemy-40012-21067791-21079778-chs.json`；可由 `scripts/fetch-gachabase-enemy-diff.mjs` 重跑。递归比较 `enemyVariants.previous/current` 恰好 21 条，全部属于 31736/31737。
- 仓库现有 690491/690481 两期的 `monster_list` 键均明确为 **31734**，两期 `monster_weakness` 均只有火属性；31734 的 affinities 与六项 buildup_curves 在 source/target 间逐字段相同。因此不能把 31736/31737 的热更值套到这两期，`public/static/boss-presets.json` 本轮有意零差异。30060/40020 仍无生产预设，零改动。
- 判据：`npm run test:scope -- src/composables/__tests__/bossHotfix351.test.ts src/composables/__tests__/bossPresetsData.test.ts`，实测 2 文件 **9/9** 通过；测试同时锁定 31734 不变量、两期真实 variant 键和现有抗性表。
