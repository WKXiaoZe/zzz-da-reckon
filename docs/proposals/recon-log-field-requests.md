# 逆向侧 · combat-log 补字段需求（3 条，按价值排序）

来源：zzz-calculator 虚实对账（菲柚丹 1641/1411/1581，2026-11-25 ~ 11-29 共 213 场日志）。

---

## ① 【最高价值】紊乱事件：被覆盖异常的实际剩余时长

**现状**：`disorder_ratio` 的说明是「the game's DamageCal_DisorderDamageRatio, already folded into base_damage (not multiplied again)」。
它把**紊乱倍率**折进了 `base_damage`，而这些信息里同时混了：

```
紊乱倍率 = 450(基础) + disorderBaseMultiplierBonus + floor(T / 跳间隔) × 单跳倍率
                                                          ↑ T = 被覆盖异常的实际剩余秒数
```

现在只能从 `base_damage / scaling_value` 反解出**总倍率**，T 与 bonus 分不开。

**为什么重要**：引擎的 T 走一个理论公式 `T = 完整时长 × (1 − 该元素积蓄占比)`（用户 2026-11-17 口径）。
我拿 6 场实测反解，发现**同样 0.74 的火积蓄占比，B26 的 T 是 0.5s、B27 是 9.5s，差 19 倍** —— 
说明这个理论公式跟我猜的自变量对不上，但**我无法判定是公式错、还是我反解的 T 被 bonus 污染了**。
没有这个字段，紊乱伤害对账（引擎 211K vs 实战 4174K，19.7 倍）永远无法归因。

**要什么**（任选其一，越靠前越好）：

1. `disorder_remaining_s`：紊乱触发那一刻，被破坏的那个异常状态**还剩多少秒**（游戏内部值，float）。
2. 若拿不到内部值：`disorder_multiplier` = `DamageCal_DisorderDamageRatio` 的**原始倍率数值**（不要折进 base_damage），
   同时给 `disorder_base_multiplier_bonus`（元素专属加成，如物理的畏缩加成）。
3. 若连这个也拆不开：至少给 `disorder_victim_element`（被紊乱覆盖掉的是哪个元素）+ `disorder_victim_apply_time_s`
   （该异常状态的施加时刻），我自己用「施加时刻 → 紊乱时刻」的间隔去逼近。

**为什么第 3 条也能用**：B27 实测紊乱时刻与该元素 `buffSpans` 的 `start_s` **完全相同**（间隔 0.00），
说明 `buffSpans` 记的是「被覆盖时结束」而不是「自然到期结束」。如果你能区分这两种结束原因
（`end_reason: natural | overwritten | dispelled`），那也够用。

---

## ② 【阻塞中】`build` / `buildDiscs` / `buildDiscSubs` 三张表全库丢失

**现状**：全库 **213 场 `combat-log.json` 里一场都没有这三张表**（我扫了所有 json 顶层键，`build` 完全不存在）。
可 `scripts/extract-battle-fixture.mjs` 的注释里明确写过 `build` 表长什么样（member / agent_id / cinema_level /
wengine_id / wengine_mod_level / set_4pc / set_2pc），而且有 `.prev.json` 备份的场次里备份是有这张表的
⇒ 这是**生成侧回归**，不是「本来就没有」。

**后果**：引擎的配装输入填不进去。以 B27 为例，菲欧妮实战掌控 **255**、引擎只能按推荐配装给到 **209.76**，
单这一项就让火积蓄 47.6K vs 实战 77.6K（1.63×）。**没有配装表，任何「引擎 vs 实战」的差都不可归因。**

**要什么**：恢复这三张表即可，格式与 `scripts/extract-battle-fixture.mjs` 注释里的列一致。

---

## ③ 【低优先】`fieldwalk` 回归（2026-11-29 18:04 那批）

**现状**：2026-11-29 18.04.28 那批日志 battle 1/2/3 **全部 `no damage recorded`**，
`hitlog-startup.log` 里是：

```
166797ms info(hitlog): fieldwalk: ConfigEntityAnimEvent.ActiveDynamicProp unresolved (NotFound)   ×8
172156ms info(hitlog): fieldwalk: 8 attempts without a complete walk; decoded columns stay 0
```

`grep -c "decoded columns stay 0"` 在 200+ 批次里**只有这一批命中** ⇒ 是那天下下午改字段走查引入的。
应该是新增了 `ConfigEntityAnimEvent.ActiveDynamicProp` 这个必填字段、但没加 fallback。

**要什么**：给 `ActiveDynamicProp` 一个 unresolved 时的降级路径（跳过该字段继续走查），
而不是「8 次尝试失败 ⇒ 整场 decoded columns 归零 ⇒ 无伤害记录」。

---

## 附：现有日志已经很好用的部分（不用改）

- `buildup_base × buildup_mastery × buildup_multiplier × buildup_check` 四因子分解，800 行里 779 行逐位自洽 —— 靠它我定位到了柚叶 C1 的一个「凭空多出 ×1.3 积蓄效率」的错误。
- `startingStats` 的**行序**就是槽位号（B27 = [Remielle, Yuzuha, Phoenix]，与 `hits.attacker` 的元素分布互证）—— 靠它修掉了一个「写死角色名导致整队被静默丢弃」的 bug。
- `buffSpans` 的 `start_s/end_s` 能直接读出首次异常时刻 —— 已经据此做了「开局空窗」旋钮
  （**该值配装相关，不作产品默认**：全库 84 场实测跨队 12.12s ~ 155.71s，中位 46.96s）。
