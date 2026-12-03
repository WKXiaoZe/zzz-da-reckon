/**
 * 叶瞬光三队人工板：正式引擎可复现场景（2026-12-03）。
 * 所有场景均无失衡轴、无测试侧 interactionOverrides；逐招设置与零动态吸收口径都保存在 delta。
 * B31/B34 是同队不同样本；B34 归尘 65% 是该样本展示档，不是队伍常数。
 */
import type { BoardPoint } from '@/composables/manualBoard'
import type { PointScene } from '@/types/configDelta'

const DAMAGE = {
  B27: 209903433.91096923,
  B31: 183303643.57511148,
  B33: 151259218.79544577,
  B34: 177177327.81320542,
} as const

const DELTAS = {
  "27": {
    "team": [
      {
        "slot": 0,
        "agentId": "1431",
        "cinemaLevel": 2,
        "wEngineId": "14143",
        "wEngineModLevel": 1,
        "potentialLevel": null,
        "driveDisc": {
          "fourPieceSetId": "33500",
          "twoPieceSetId": "32800",
          "thirdTwoPieceSetId": null,
          "mainStats": {
            "4": "atkPct",
            "5": "atkPct",
            "6": "atkPct"
          },
          "subStatAllocation": {
            "atkPct": 13,
            "critDmg": 14,
            "defPct": 2,
            "penFlat": 3,
            "atkFlat": 4,
            "critRate": 13,
            "defFlat": 1,
            "hpPct": 1
          },
          "setCounts": {
            "32800": 2,
            "33500": 4
          }
        },
        "parryCount": 0,
        "blockCount": 0,
        "dodgeCounterCount": 0,
        "chainCountPerStun": 1,
        "basicAttackTimeWeight": 1,
        "dualCounterCount": 0,
        "assaultOrderCount": 0,
        "perfectBlockCount": 0,
        "yixuanInk2Count": 0,
        "yixuanInk3Count": 0,
        "yixuanPerfectBlockCount": 0,
        "yixuanExtremeAssistCount": -1,
        "promiaNiyingCount": 0,
        "tauntCancelCount": 0,
        "thunderTriggerCount": 0,
        "kafkaAriaSharePercent": 0,
        "claretBurialInterruptCount": 0,
        "potentialEnabled": false
      },
      {
        "slot": 1,
        "agentId": "1481",
        "cinemaLevel": 2,
        "wEngineId": "14148",
        "wEngineModLevel": 1,
        "potentialLevel": null,
        "driveDisc": {
          "fourPieceSetId": "33200",
          "twoPieceSetId": "33400",
          "thirdTwoPieceSetId": null,
          "mainStats": {
            "4": "critRate",
            "5": "physicalDmg",
            "6": "energyRegen"
          },
          "subStatAllocation": {
            "atkPct": 7,
            "critRate": 15,
            "hpFlat": 4,
            "critDmg": 18,
            "defPct": 1,
            "defFlat": 2
          },
          "setCounts": {
            "33200": 4,
            "33400": 2
          }
        },
        "parryCount": 0,
        "blockCount": 0,
        "dodgeCounterCount": 1,
        "chainCountPerStun": 1,
        "basicAttackTimeWeight": 1,
        "dualCounterCount": 0,
        "assaultOrderCount": 0,
        "perfectBlockCount": 0,
        "yixuanInk2Count": 0,
        "yixuanInk3Count": 0,
        "yixuanPerfectBlockCount": 0,
        "yixuanExtremeAssistCount": -1,
        "promiaNiyingCount": 0,
        "tauntCancelCount": 0,
        "thunderTriggerCount": 0,
        "kafkaAriaSharePercent": 0,
        "claretBurialInterruptCount": 0,
        "potentialEnabled": false
      },
      {
        "slot": 2,
        "agentId": "1491",
        "cinemaLevel": 1,
        "wEngineId": "14149",
        "wEngineModLevel": 1,
        "potentialLevel": null,
        "driveDisc": {
          "fourPieceSetId": "33400",
          "twoPieceSetId": "31600",
          "thirdTwoPieceSetId": null,
          "mainStats": {
            "4": "atkPct",
            "5": "atkPct",
            "6": "energyRegen"
          },
          "subStatAllocation": {
            "critRate": 4,
            "critDmg": 16,
            "atkPct": 16,
            "penFlat": 3,
            "atkFlat": 9,
            "anomalyProficiency": 1,
            "hpFlat": 1
          },
          "setCounts": {
            "31600": 2,
            "33400": 4
          }
        },
        "parryCount": 0,
        "blockCount": 0,
        "dodgeCounterCount": 0,
        "chainCountPerStun": 0,
        "basicAttackTimeWeight": 0,
        "dualCounterCount": 0,
        "assaultOrderCount": 0,
        "perfectBlockCount": 0,
        "yixuanInk2Count": 0,
        "yixuanInk3Count": 0,
        "yixuanPerfectBlockCount": 0,
        "yixuanExtremeAssistCount": -1,
        "promiaNiyingCount": 0,
        "tauntCancelCount": 0,
        "thunderTriggerCount": 0,
        "kafkaAriaSharePercent": 0,
        "claretBurialInterruptCount": 0,
        "potentialEnabled": false
      }
    ],
    "globalBuffs": [],
    "teammateBuffSelections": {
      "buff_j8kf2r9m4q": {
        "enabled": true,
        "coverage": 100
      },
      "buff_23620b7000": {
        "enabled": true,
        "coverage": 100
      },
      "buff_v6p3n8x2la": {
        "enabled": true,
        "coverage": 100
      },
      "qianxia.cinema_1.cat_gaze_def_reduction": {
        "enabled": true,
        "coverage": 100
      },
      "qianxia.cinema_2.aether_curtain_atk_pct": {
        "enabled": false,
        "coverage": 100
      },
      "qianxia.cinema_4.ultimate_team_dmg_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "buff_6646686e01": {
        "enabled": true,
        "coverage": 100
      },
      "buff_81803b7f10": {
        "enabled": true,
        "coverage": 100
      },
      "liuyin.cinema_1.good_review_res_ignore": {
        "enabled": true,
        "coverage": 100
      },
      "liuyin.cinema_2.complaint_damage_bonus": {
        "enabled": true,
        "coverage": 100
      },
      "buff_7a09645b2f": {
        "enabled": false,
        "coverage": 100
      },
      "zhao.additional_ability.dmg_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "zhao.cinema_1.off_field_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "zhao.cinema_2.heal_team_atk_pct": {
        "enabled": false,
        "coverage": 100
      },
      "buff_1f08564414": {
        "enabled": false,
        "coverage": 100
      },
      "buff_ee0be3abab": {
        "enabled": false,
        "coverage": 100
      },
      "buff_ce11acbda2": {
        "enabled": false,
        "coverage": 100
      },
      "buff_a9ab2c0d63": {
        "enabled": false,
        "coverage": 100
      },
      "buff_2c59dfda5b": {
        "enabled": false,
        "coverage": 100
      },
      "nangong_angel_stun_buildup": {
        "enabled": false,
        "coverage": 100
      },
      "nangong_angel_stun_buildup_chain": {
        "enabled": false,
        "coverage": 100
      },
      "buff_883a921c63": {
        "enabled": false,
        "coverage": 100
      },
      "1411.additional_ability.anomaly_damage_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "1411.cinema_1.amplify_additional_ability": {
        "enabled": false,
        "coverage": 100
      },
      "buff_8857e98214": {
        "enabled": false,
        "coverage": 100
      },
      "1411.cinema_6.disorder_multiplier_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.atk_1_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.atk_2_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.atk_3_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.prismatic_buildup": {
        "enabled": false,
        "coverage": 100
      },
      "1581.cinema_1.teammate_anomaly_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "1581.cinema_2.prismatic_anomaly_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "1581.core_passive.refringe_3_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.core_andante_atk": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.special_aria_buff": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.cinema_1.enemy_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.cinema_2.core_andante_atk_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "rina.core_pen_ratio": {
        "enabled": false,
        "coverage": 100
      },
      "rina.additional_electric_damage": {
        "enabled": false,
        "coverage": 100
      },
      "rina.cinema_1.core_pen_ratio_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "rina.cinema_6.electric_damage_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "rina_potential_team_atk_def": {
        "enabled": false,
        "coverage": 100
      },
      "lucy.ex_special_cheer_on": {
        "enabled": false,
        "coverage": 100
      },
      "lucy.cinema_4.cheer_on_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "nicole.core_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "nicole.additional_ether_damage": {
        "enabled": false,
        "coverage": 100
      },
      "nicole.cinema_6.energy_field_crit_rate": {
        "enabled": false,
        "coverage": 100
      },
      "soukaku.core_fly_the_flag_atk": {
        "enabled": false,
        "coverage": 100
      },
      "soukaku.additional_ice_damage": {
        "enabled": false,
        "coverage": 100
      },
      "soukaku.cinema_4.fly_the_flag_ice_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "yanagi.core_disorder_multiplier_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "yanagi.cinema_4.insight_pen_ratio": {
        "enabled": false,
        "coverage": 100
      },
      "1171.cinema_2_heat_pierce": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.core_morale_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.additional_morale_ice_fire_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.cinema_1_extra_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.cinema_2_rout_stun_and_morale_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "lycaon.core_metal_legs_res_and_other_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "lycaon.additional_graceful_pack_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.core_subjugation_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.cinema_1_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.cinema_2_subjugation_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.cinema_6_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "trigger.core_gap_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "trigger.cinema_1_extra_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "trigger.cinema_2_hunter_eye_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.core_radiant_aegis_atk": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.additional_battle_spirit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.cinema_1_aegis_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.cinema_2_core_atk_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.core_electric_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.additional_toxin_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.cinema_1_core_def_ignore_and_electric_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.ultimate_curtain_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "orphie.core_crosshair_focus_atk": {
        "enabled": false,
        "coverage": 100
      },
      "orphie.additional_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "orphie.cinema_1_crosshair_focus_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "seed.core_vanguard_bright_attack": {
        "enabled": false,
        "coverage": 100
      },
      "seed.cinema_2_encirclement_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.core_dream_song": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.ex_special_darkbreaker_sheer_force": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.additional_long_night_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.cinema_1_dream_song_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.cinema_2_darkbreaker_sheer_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.core_open_meridians_sheer_force": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.additional_stupefaction_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.cinema_1_stupefaction_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.cinema_6_open_meridians_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "1261.core_insight": {
        "enabled": false,
        "coverage": 100
      },
      "1261.cinema_2_assault_crit": {
        "enabled": false,
        "coverage": 100
      },
      "1261.cinema_4_anomaly_damage": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.additional_technical_gap": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.additional_bangboo_barrage": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.cinema_1_aggressive_foresight": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.cinema_2_technical_gap_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "claret.additional_ability_residual_edge": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.core_tiger_roar": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.extra_ability_team_decibel": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.cinema_1_stun_dmg_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.cinema_2_tiger_roar_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.potential_chain_ult_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "yidhari.core_curtain_hp": {
        "enabled": false,
        "coverage": 100
      },
      "yidhari.cinema4_curtain_hp": {
        "enabled": false,
        "coverage": 100
      },
      "ben.additional_shield_crit_rate": {
        "enabled": false,
        "coverage": 100
      },
      "corin_c2_enemy_phys_res": {
        "enabled": false,
        "coverage": 100
      },
      "miyabi_c1_team_buildup": {
        "enabled": false,
        "coverage": 100
      },
      "koleda_potential_team_crit": {
        "enabled": false,
        "coverage": 100
      },
      "anton_c4_team_crit": {
        "enabled": false,
        "coverage": 100
      },
      "grace_extra_shock_damage": {
        "enabled": false,
        "coverage": 100
      },
      "grace_c1_team_energy": {
        "enabled": false,
        "coverage": 100
      },
      "grace_c2_enemy_electric_debuff": {
        "enabled": false,
        "coverage": 100
      },
      "seth_core_teammate_shield": {
        "enabled": false,
        "coverage": 100
      },
      "seth_extra_enemy_anomaly_res": {
        "enabled": false,
        "coverage": 100
      },
      "piper_extra_team_damage": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_potential_team_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_potential_disorder": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_extra_team_erosion": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_c1_enemy_anomaly_damage": {
        "enabled": false,
        "coverage": 100
      },
      "pulchra_extra_trap_followup": {
        "enabled": false,
        "coverage": 100
      },
      "pulchra_cinema_6_trap_all": {
        "enabled": false,
        "coverage": 100
      },
      "anby_zero_core_silverstar_crit": {
        "enabled": false,
        "coverage": 100
      },
      "anby_zero_extra_team_followup": {
        "enabled": false,
        "coverage": 100
      },
      "anby_zero_potential_followup": {
        "enabled": false,
        "coverage": 100
      },
      "alice_c1_enemy_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "alice_c2_team_assault_damage": {
        "enabled": false,
        "coverage": 100
      },
      "banyue_c1_enemy_fire_debuff": {
        "enabled": false,
        "coverage": 100
      },
      "aire_extra_erosion_duration": {
        "enabled": false,
        "coverage": 100
      },
      "aire_ultimate_team_atk": {
        "enabled": false,
        "coverage": 100
      },
      "promethea_core_team_voidflare": {
        "enabled": false,
        "coverage": 100
      },
      "promethea_extra_guilty_presumption": {
        "enabled": false,
        "coverage": 100
      },
      "promethea_c1_extra_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "promia_ice_team_release_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "peiluo_core_stun_duration": {
        "enabled": false,
        "coverage": 100
      },
      "sunbringer_unity_sharp_crit": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.additional_ability_team_stun_vuln": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.additional_ability_infection_zone": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.additional_ability_team_stun_duration": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.cinema_1_enemy_res": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.cinema_2_stun_vulnerability": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.scorch_anomaly_crit_rate": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.scorch_anomaly_crit_dmg_base": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.scorch_anomaly_crit_dmg_additional": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.cinema1_scorch_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "kafka_c1_disorder": {
        "enabled": false,
        "coverage": 100
      },
      "kafka_disorder_crit": {
        "enabled": false,
        "coverage": 100
      },
      "kafka_disorder_stun_vuln": {
        "enabled": false,
        "coverage": 100
      },
      "robin_guard_shield_team_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "robin_c1_team_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "robin_c2_enemy_res": {
        "enabled": false,
        "coverage": 100
      }
    },
    "teammateBuffManualCoverages": {},
    "wEngineEffectCoverages": {},
    "discEffectCoverages": {},
    "subStatAllocationManual": {},
    "resourceUtilization": {},
    "mechanicSettings": {
      "time.comboAlignAbsorbRatio": 0,
      "liuyin.ultimateTargetSlot": 0,
      "liuyin.previousTeammateSlot": 0,
      "yeshuguang.formAxis": 0
    },
    "teamMechanicSettings": {},
    "anomalyUtilizationRates": {},
    "anomalyOpeningGapSeconds": 0,
    "anomalySettlementShares": {},
    "enemy": {
      "hp": 3347324928,
      "stunValue": 17582.7,
      "stunTime": 15.6968,
      "stunCountLock": -1,
      "stunVuln": 1.5,
      "defense": 952.8,
      "level": 70,
      "anomalyCoeff": 1,
      "bossAnomalyCoeff": 1,
      "bossStunGift": 0,
      "shieldCount": 0,
      "energyShield": 0,
      "invincibleTime": 0,
      "battleTime": 180,
      "bodySize": "large",
      "damageResistances": {
        "physical": 0,
        "fire": 0,
        "ice": 0,
        "electric": 0,
        "ether": 0,
        "wind": 0
      },
      "stunResistances": {
        "physical": 0,
        "fire": 0,
        "ice": 0,
        "electric": 0,
        "ether": 0,
        "wind": 0
      },
      "anomalyResistances": {
        "physical": 0,
        "fire": 0,
        "ice": 0,
        "electric": 0,
        "ether": 0,
        "wind": 0
      },
      "weakness": [],
      "kind": "unknown",
      "initialHp": 3347324928,
      "finalHp": 3135614624,
      "defReduction": {
        "identifiable": false,
        "perRowDerivable": true,
        "candidates": [
          0,
          2.83,
          7,
          9.83,
          10.26,
          16.83,
          17.72,
          21,
          21.7,
          21.76,
          22.83,
          23.83,
          29.83,
          36.83,
          43.83,
          62.83,
          69.83,
          83.83
        ],
        "deliverAs": "perRow",
        "perRowPath": "enemy.observed.defReductionPerRow",
        "spread": 83.833759
      }
    },
    "comboAlignOverrides": {
      "1431": {
        "1431016": 1,
        "1431019": 1
      },
      "1491": {
        "1491007": 0.5554881746513038,
        "1491008": 1
      }
    },
    "stunAxes": [],
    "stunAxisPlans": [],
    "useStunAxis": false,
    "autoYidhariAxis": true,
    "interactionsLocked": false,
    "timeWeightStrategy": "balanced",
    "appliedBoss": null
  },
  "31": {
    "team": [
      {
        "slot": 0,
        "agentId": "1431",
        "cinemaLevel": 2,
        "wEngineId": "14143",
        "wEngineModLevel": 1,
        "potentialLevel": null,
        "driveDisc": {
          "fourPieceSetId": "33500",
          "twoPieceSetId": "32800",
          "thirdTwoPieceSetId": null,
          "mainStats": {
            "4": "atkPct",
            "5": "atkPct",
            "6": "atkPct"
          },
          "subStatAllocation": {
            "atkPct": 13,
            "critDmg": 14,
            "defPct": 2,
            "penFlat": 3,
            "atkFlat": 4,
            "critRate": 13,
            "defFlat": 1,
            "hpPct": 1
          },
          "setCounts": {
            "32800": 2,
            "33500": 4
          }
        },
        "parryCount": 0,
        "blockCount": 0,
        "dodgeCounterCount": 0,
        "chainCountPerStun": 1,
        "basicAttackTimeWeight": 1,
        "dualCounterCount": 0,
        "assaultOrderCount": 0,
        "perfectBlockCount": 0,
        "yixuanInk2Count": 0,
        "yixuanInk3Count": 0,
        "yixuanPerfectBlockCount": 0,
        "yixuanExtremeAssistCount": -1,
        "promiaNiyingCount": 0,
        "tauntCancelCount": 0,
        "thunderTriggerCount": 0,
        "kafkaAriaSharePercent": 0,
        "claretBurialInterruptCount": 0,
        "potentialEnabled": false
      },
      {
        "slot": 1,
        "agentId": "1481",
        "cinemaLevel": 2,
        "wEngineId": "14148",
        "wEngineModLevel": 1,
        "potentialLevel": null,
        "driveDisc": {
          "fourPieceSetId": "33200",
          "twoPieceSetId": "33400",
          "thirdTwoPieceSetId": null,
          "mainStats": {
            "4": "critRate",
            "5": "physicalDmg",
            "6": "energyRegen"
          },
          "subStatAllocation": {
            "atkPct": 7,
            "critRate": 15,
            "hpFlat": 4,
            "critDmg": 18,
            "defPct": 1,
            "defFlat": 2
          },
          "setCounts": {
            "33200": 4,
            "33400": 2
          }
        },
        "parryCount": 0,
        "blockCount": 0,
        "dodgeCounterCount": 1,
        "chainCountPerStun": 1,
        "basicAttackTimeWeight": 1,
        "dualCounterCount": 0,
        "assaultOrderCount": 0,
        "perfectBlockCount": 0,
        "yixuanInk2Count": 0,
        "yixuanInk3Count": 0,
        "yixuanPerfectBlockCount": 0,
        "yixuanExtremeAssistCount": -1,
        "promiaNiyingCount": 0,
        "tauntCancelCount": 0,
        "thunderTriggerCount": 0,
        "kafkaAriaSharePercent": 0,
        "claretBurialInterruptCount": 0,
        "potentialEnabled": false
      },
      {
        "slot": 2,
        "agentId": "1341",
        "cinemaLevel": 0,
        "wEngineId": "14134",
        "wEngineModLevel": 1,
        "potentialLevel": 6,
        "driveDisc": {
          "fourPieceSetId": "33700",
          "twoPieceSetId": "33100",
          "thirdTwoPieceSetId": null,
          "mainStats": {
            "4": "hpPct",
            "5": "hpPct",
            "6": "energyRegen"
          },
          "subStatAllocation": {
            "hpPct": 20,
            "critRate": 3,
            "critDmg": 13,
            "defFlat": 5,
            "hpFlat": 5,
            "atkFlat": 1
          },
          "setCounts": {
            "33100": 2,
            "33700": 4
          }
        },
        "parryCount": 0,
        "blockCount": 0,
        "dodgeCounterCount": 0,
        "chainCountPerStun": 0,
        "basicAttackTimeWeight": 0,
        "dualCounterCount": 0,
        "assaultOrderCount": 0,
        "perfectBlockCount": 0,
        "yixuanInk2Count": 0,
        "yixuanInk3Count": 0,
        "yixuanPerfectBlockCount": 0,
        "yixuanExtremeAssistCount": -1,
        "promiaNiyingCount": 0,
        "tauntCancelCount": 0,
        "thunderTriggerCount": 0,
        "kafkaAriaSharePercent": 0,
        "claretBurialInterruptCount": 0,
        "potentialEnabled": true
      }
    ],
    "globalBuffs": [],
    "teammateBuffSelections": {
      "buff_j8kf2r9m4q": {
        "enabled": false,
        "coverage": 100
      },
      "buff_23620b7000": {
        "enabled": false,
        "coverage": 100
      },
      "buff_v6p3n8x2la": {
        "enabled": false,
        "coverage": 100
      },
      "qianxia.cinema_1.cat_gaze_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "qianxia.cinema_2.aether_curtain_atk_pct": {
        "enabled": false,
        "coverage": 100
      },
      "qianxia.cinema_4.ultimate_team_dmg_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "buff_6646686e01": {
        "enabled": true,
        "coverage": 100
      },
      "buff_81803b7f10": {
        "enabled": true,
        "coverage": 100
      },
      "liuyin.cinema_1.good_review_res_ignore": {
        "enabled": true,
        "coverage": 100
      },
      "liuyin.cinema_2.complaint_damage_bonus": {
        "enabled": true,
        "coverage": 100
      },
      "buff_7a09645b2f": {
        "enabled": true,
        "coverage": 100
      },
      "zhao.additional_ability.dmg_bonus": {
        "enabled": true,
        "coverage": 100
      },
      "zhao.cinema_1.off_field_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "zhao.cinema_2.heal_team_atk_pct": {
        "enabled": false,
        "coverage": 100
      },
      "buff_1f08564414": {
        "enabled": false,
        "coverage": 100
      },
      "buff_ee0be3abab": {
        "enabled": false,
        "coverage": 100
      },
      "buff_ce11acbda2": {
        "enabled": false,
        "coverage": 100
      },
      "buff_a9ab2c0d63": {
        "enabled": false,
        "coverage": 100
      },
      "buff_2c59dfda5b": {
        "enabled": false,
        "coverage": 100
      },
      "nangong_angel_stun_buildup": {
        "enabled": false,
        "coverage": 100
      },
      "nangong_angel_stun_buildup_chain": {
        "enabled": false,
        "coverage": 100
      },
      "buff_883a921c63": {
        "enabled": false,
        "coverage": 100
      },
      "1411.additional_ability.anomaly_damage_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "1411.cinema_1.amplify_additional_ability": {
        "enabled": false,
        "coverage": 100
      },
      "buff_8857e98214": {
        "enabled": false,
        "coverage": 100
      },
      "1411.cinema_6.disorder_multiplier_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.atk_1_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.atk_2_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.atk_3_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.prismatic_buildup": {
        "enabled": false,
        "coverage": 100
      },
      "1581.cinema_1.teammate_anomaly_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "1581.cinema_2.prismatic_anomaly_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "1581.core_passive.refringe_3_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.core_andante_atk": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.special_aria_buff": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.cinema_1.enemy_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.cinema_2.core_andante_atk_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "rina.core_pen_ratio": {
        "enabled": false,
        "coverage": 100
      },
      "rina.additional_electric_damage": {
        "enabled": false,
        "coverage": 100
      },
      "rina.cinema_1.core_pen_ratio_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "rina.cinema_6.electric_damage_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "rina_potential_team_atk_def": {
        "enabled": false,
        "coverage": 100
      },
      "lucy.ex_special_cheer_on": {
        "enabled": false,
        "coverage": 100
      },
      "lucy.cinema_4.cheer_on_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "nicole.core_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "nicole.additional_ether_damage": {
        "enabled": false,
        "coverage": 100
      },
      "nicole.cinema_6.energy_field_crit_rate": {
        "enabled": false,
        "coverage": 100
      },
      "soukaku.core_fly_the_flag_atk": {
        "enabled": false,
        "coverage": 100
      },
      "soukaku.additional_ice_damage": {
        "enabled": false,
        "coverage": 100
      },
      "soukaku.cinema_4.fly_the_flag_ice_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "yanagi.core_disorder_multiplier_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "yanagi.cinema_4.insight_pen_ratio": {
        "enabled": false,
        "coverage": 100
      },
      "1171.cinema_2_heat_pierce": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.core_morale_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.additional_morale_ice_fire_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.cinema_1_extra_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.cinema_2_rout_stun_and_morale_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "lycaon.core_metal_legs_res_and_other_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "lycaon.additional_graceful_pack_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.core_subjugation_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.cinema_1_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.cinema_2_subjugation_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.cinema_6_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "trigger.core_gap_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "trigger.cinema_1_extra_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "trigger.cinema_2_hunter_eye_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.core_radiant_aegis_atk": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.additional_battle_spirit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.cinema_1_aegis_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.cinema_2_core_atk_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.core_electric_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.additional_toxin_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.cinema_1_core_def_ignore_and_electric_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.ultimate_curtain_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "orphie.core_crosshair_focus_atk": {
        "enabled": false,
        "coverage": 100
      },
      "orphie.additional_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "orphie.cinema_1_crosshair_focus_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "seed.core_vanguard_bright_attack": {
        "enabled": false,
        "coverage": 100
      },
      "seed.cinema_2_encirclement_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.core_dream_song": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.ex_special_darkbreaker_sheer_force": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.additional_long_night_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.cinema_1_dream_song_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.cinema_2_darkbreaker_sheer_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.core_open_meridians_sheer_force": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.additional_stupefaction_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.cinema_1_stupefaction_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.cinema_6_open_meridians_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "1261.core_insight": {
        "enabled": false,
        "coverage": 100
      },
      "1261.cinema_2_assault_crit": {
        "enabled": false,
        "coverage": 100
      },
      "1261.cinema_4_anomaly_damage": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.additional_technical_gap": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.additional_bangboo_barrage": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.cinema_1_aggressive_foresight": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.cinema_2_technical_gap_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "claret.additional_ability_residual_edge": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.core_tiger_roar": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.extra_ability_team_decibel": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.cinema_1_stun_dmg_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.cinema_2_tiger_roar_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.potential_chain_ult_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "yidhari.core_curtain_hp": {
        "enabled": false,
        "coverage": 100
      },
      "yidhari.cinema4_curtain_hp": {
        "enabled": false,
        "coverage": 100
      },
      "ben.additional_shield_crit_rate": {
        "enabled": false,
        "coverage": 100
      },
      "corin_c2_enemy_phys_res": {
        "enabled": false,
        "coverage": 100
      },
      "miyabi_c1_team_buildup": {
        "enabled": false,
        "coverage": 100
      },
      "koleda_potential_team_crit": {
        "enabled": false,
        "coverage": 100
      },
      "anton_c4_team_crit": {
        "enabled": false,
        "coverage": 100
      },
      "grace_extra_shock_damage": {
        "enabled": false,
        "coverage": 100
      },
      "grace_c1_team_energy": {
        "enabled": false,
        "coverage": 100
      },
      "grace_c2_enemy_electric_debuff": {
        "enabled": false,
        "coverage": 100
      },
      "seth_core_teammate_shield": {
        "enabled": false,
        "coverage": 100
      },
      "seth_extra_enemy_anomaly_res": {
        "enabled": false,
        "coverage": 100
      },
      "piper_extra_team_damage": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_potential_team_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_potential_disorder": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_extra_team_erosion": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_c1_enemy_anomaly_damage": {
        "enabled": false,
        "coverage": 100
      },
      "pulchra_extra_trap_followup": {
        "enabled": false,
        "coverage": 100
      },
      "pulchra_cinema_6_trap_all": {
        "enabled": false,
        "coverage": 100
      },
      "anby_zero_core_silverstar_crit": {
        "enabled": false,
        "coverage": 100
      },
      "anby_zero_extra_team_followup": {
        "enabled": false,
        "coverage": 100
      },
      "anby_zero_potential_followup": {
        "enabled": false,
        "coverage": 100
      },
      "alice_c1_enemy_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "alice_c2_team_assault_damage": {
        "enabled": false,
        "coverage": 100
      },
      "banyue_c1_enemy_fire_debuff": {
        "enabled": false,
        "coverage": 100
      },
      "aire_extra_erosion_duration": {
        "enabled": false,
        "coverage": 100
      },
      "aire_ultimate_team_atk": {
        "enabled": false,
        "coverage": 100
      },
      "promethea_core_team_voidflare": {
        "enabled": false,
        "coverage": 100
      },
      "promethea_extra_guilty_presumption": {
        "enabled": false,
        "coverage": 100
      },
      "promethea_c1_extra_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "promia_ice_team_release_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "peiluo_core_stun_duration": {
        "enabled": false,
        "coverage": 100
      },
      "sunbringer_unity_sharp_crit": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.additional_ability_team_stun_vuln": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.additional_ability_infection_zone": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.additional_ability_team_stun_duration": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.cinema_1_enemy_res": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.cinema_2_stun_vulnerability": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.scorch_anomaly_crit_rate": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.scorch_anomaly_crit_dmg_base": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.scorch_anomaly_crit_dmg_additional": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.cinema1_scorch_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "kafka_c1_disorder": {
        "enabled": false,
        "coverage": 100
      },
      "kafka_disorder_crit": {
        "enabled": false,
        "coverage": 100
      },
      "kafka_disorder_stun_vuln": {
        "enabled": false,
        "coverage": 100
      },
      "robin_guard_shield_team_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "robin_c1_team_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "robin_c2_enemy_res": {
        "enabled": false,
        "coverage": 100
      }
    },
    "teammateBuffManualCoverages": {},
    "wEngineEffectCoverages": {},
    "discEffectCoverages": {},
    "subStatAllocationManual": {},
    "resourceUtilization": {},
    "mechanicSettings": {
      "time.comboAlignAbsorbRatio": 0,
      "liuyin.ultimateTargetSlot": 0,
      "liuyin.previousTeammateSlot": 0,
      "yeshuguang.formAxis": 0
    },
    "teamMechanicSettings": {},
    "anomalyUtilizationRates": {},
    "anomalyOpeningGapSeconds": 0,
    "anomalySettlementShares": {},
    "enemy": {
      "hp": 3347324928,
      "stunValue": 17582.7,
      "stunTime": 16.1751,
      "stunCountLock": -1,
      "stunVuln": 1.5,
      "defense": 952.8,
      "level": 70,
      "anomalyCoeff": 1,
      "bossAnomalyCoeff": 1,
      "bossStunGift": 0,
      "shieldCount": 0,
      "energyShield": 0,
      "invincibleTime": 0,
      "battleTime": 180,
      "bodySize": "large",
      "damageResistances": {
        "physical": 0,
        "fire": 0,
        "ice": -15,
        "electric": 0,
        "ether": 0,
        "wind": 0
      },
      "stunResistances": {
        "physical": 0,
        "fire": 0,
        "ice": 0,
        "electric": 0,
        "ether": 0,
        "wind": 0
      },
      "anomalyResistances": {
        "physical": 0,
        "fire": 0,
        "ice": 0,
        "electric": 0,
        "ether": 0,
        "wind": 0
      },
      "weakness": [],
      "kind": "unknown",
      "initialHp": 3347324928,
      "finalHp": 3167894944,
      "defReduction": {
        "identifiable": false,
        "perRowDerivable": true,
        "candidates": [
          0,
          2.83,
          22.83,
          62.83
        ],
        "deliverAs": "perRow",
        "perRowPath": "enemy.observed.defReductionPerRow",
        "spread": 62.833757
      }
    },
    "comboAlignOverrides": {
      "1431": {
        "1431016": 1,
        "1431019": 1
      }
    },
    "stunAxes": [],
    "stunAxisPlans": [],
    "useStunAxis": false,
    "autoYidhariAxis": true,
    "interactionsLocked": false,
    "timeWeightStrategy": "balanced",
    "appliedBoss": null
  },
  "33": {
    "team": [
      {
        "slot": 0,
        "agentId": "1431",
        "cinemaLevel": 2,
        "wEngineId": "14143",
        "wEngineModLevel": 1,
        "potentialLevel": null,
        "driveDisc": {
          "fourPieceSetId": "33500",
          "twoPieceSetId": "32800",
          "thirdTwoPieceSetId": null,
          "mainStats": {
            "4": "atkPct",
            "5": "atkPct",
            "6": "atkPct"
          },
          "subStatAllocation": {
            "atkPct": 13,
            "critDmg": 14,
            "defPct": 2,
            "penFlat": 3,
            "atkFlat": 4,
            "critRate": 13,
            "defFlat": 1,
            "hpPct": 1
          },
          "setCounts": {
            "32800": 2,
            "33500": 4
          }
        },
        "parryCount": 0,
        "blockCount": 0,
        "dodgeCounterCount": 0,
        "chainCountPerStun": 1,
        "basicAttackTimeWeight": 1,
        "dualCounterCount": 0,
        "assaultOrderCount": 0,
        "perfectBlockCount": 0,
        "yixuanInk2Count": 0,
        "yixuanInk3Count": 0,
        "yixuanPerfectBlockCount": 0,
        "yixuanExtremeAssistCount": -1,
        "promiaNiyingCount": 0,
        "tauntCancelCount": 0,
        "thunderTriggerCount": 0,
        "kafkaAriaSharePercent": 0,
        "claretBurialInterruptCount": 0,
        "potentialEnabled": false
      },
      {
        "slot": 1,
        "agentId": "1491",
        "cinemaLevel": 1,
        "wEngineId": "14149",
        "wEngineModLevel": 1,
        "potentialLevel": null,
        "driveDisc": {
          "fourPieceSetId": "33400",
          "twoPieceSetId": "31600",
          "thirdTwoPieceSetId": null,
          "mainStats": {
            "4": "atkPct",
            "5": "atkPct",
            "6": "energyRegen"
          },
          "subStatAllocation": {
            "critRate": 4,
            "critDmg": 16,
            "atkPct": 16,
            "penFlat": 3,
            "atkFlat": 9,
            "anomalyProficiency": 1,
            "hpFlat": 1
          },
          "setCounts": {
            "31600": 2,
            "33400": 4
          }
        },
        "parryCount": 0,
        "blockCount": 0,
        "dodgeCounterCount": 1,
        "chainCountPerStun": 0,
        "basicAttackTimeWeight": 0,
        "dualCounterCount": 0,
        "assaultOrderCount": 0,
        "perfectBlockCount": 0,
        "yixuanInk2Count": 0,
        "yixuanInk3Count": 0,
        "yixuanPerfectBlockCount": 0,
        "yixuanExtremeAssistCount": -1,
        "promiaNiyingCount": 0,
        "tauntCancelCount": 0,
        "thunderTriggerCount": 0,
        "kafkaAriaSharePercent": 0,
        "claretBurialInterruptCount": 0,
        "potentialEnabled": false
      },
      {
        "slot": 2,
        "agentId": "1341",
        "cinemaLevel": 0,
        "wEngineId": "14134",
        "wEngineModLevel": 1,
        "potentialLevel": 6,
        "driveDisc": {
          "fourPieceSetId": "33700",
          "twoPieceSetId": "33100",
          "thirdTwoPieceSetId": null,
          "mainStats": {
            "4": "hpPct",
            "5": "hpPct",
            "6": "energyRegen"
          },
          "subStatAllocation": {
            "hpPct": 20,
            "critRate": 3,
            "critDmg": 13,
            "defFlat": 5,
            "hpFlat": 5,
            "atkFlat": 1
          },
          "setCounts": {
            "33100": 2,
            "33700": 4
          }
        },
        "parryCount": 0,
        "blockCount": 0,
        "dodgeCounterCount": 0,
        "chainCountPerStun": 0,
        "basicAttackTimeWeight": 0,
        "dualCounterCount": 0,
        "assaultOrderCount": 0,
        "perfectBlockCount": 0,
        "yixuanInk2Count": 0,
        "yixuanInk3Count": 0,
        "yixuanPerfectBlockCount": 0,
        "yixuanExtremeAssistCount": -1,
        "promiaNiyingCount": 0,
        "tauntCancelCount": 0,
        "thunderTriggerCount": 0,
        "kafkaAriaSharePercent": 0,
        "claretBurialInterruptCount": 0,
        "potentialEnabled": true
      }
    ],
    "globalBuffs": [],
    "teammateBuffSelections": {
      "buff_j8kf2r9m4q": {
        "enabled": true,
        "coverage": 100
      },
      "buff_23620b7000": {
        "enabled": true,
        "coverage": 100
      },
      "buff_v6p3n8x2la": {
        "enabled": true,
        "coverage": 100
      },
      "qianxia.cinema_1.cat_gaze_def_reduction": {
        "enabled": true,
        "coverage": 100
      },
      "qianxia.cinema_2.aether_curtain_atk_pct": {
        "enabled": false,
        "coverage": 100
      },
      "qianxia.cinema_4.ultimate_team_dmg_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "buff_6646686e01": {
        "enabled": false,
        "coverage": 100
      },
      "buff_81803b7f10": {
        "enabled": false,
        "coverage": 100
      },
      "liuyin.cinema_1.good_review_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "liuyin.cinema_2.complaint_damage_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "buff_7a09645b2f": {
        "enabled": true,
        "coverage": 100
      },
      "zhao.additional_ability.dmg_bonus": {
        "enabled": true,
        "coverage": 100
      },
      "zhao.cinema_1.off_field_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "zhao.cinema_2.heal_team_atk_pct": {
        "enabled": false,
        "coverage": 100
      },
      "buff_1f08564414": {
        "enabled": false,
        "coverage": 100
      },
      "buff_ee0be3abab": {
        "enabled": false,
        "coverage": 100
      },
      "buff_ce11acbda2": {
        "enabled": false,
        "coverage": 100
      },
      "buff_a9ab2c0d63": {
        "enabled": false,
        "coverage": 100
      },
      "buff_2c59dfda5b": {
        "enabled": false,
        "coverage": 100
      },
      "nangong_angel_stun_buildup": {
        "enabled": false,
        "coverage": 100
      },
      "nangong_angel_stun_buildup_chain": {
        "enabled": false,
        "coverage": 100
      },
      "buff_883a921c63": {
        "enabled": false,
        "coverage": 100
      },
      "1411.additional_ability.anomaly_damage_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "1411.cinema_1.amplify_additional_ability": {
        "enabled": false,
        "coverage": 100
      },
      "buff_8857e98214": {
        "enabled": false,
        "coverage": 100
      },
      "1411.cinema_6.disorder_multiplier_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.atk_1_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.atk_2_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.atk_3_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.prismatic_buildup": {
        "enabled": false,
        "coverage": 100
      },
      "1581.cinema_1.teammate_anomaly_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "1581.cinema_2.prismatic_anomaly_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "1581.core_passive.refringe_3_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.core_andante_atk": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.special_aria_buff": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.cinema_1.enemy_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.cinema_2.core_andante_atk_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "rina.core_pen_ratio": {
        "enabled": false,
        "coverage": 100
      },
      "rina.additional_electric_damage": {
        "enabled": false,
        "coverage": 100
      },
      "rina.cinema_1.core_pen_ratio_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "rina.cinema_6.electric_damage_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "rina_potential_team_atk_def": {
        "enabled": false,
        "coverage": 100
      },
      "lucy.ex_special_cheer_on": {
        "enabled": false,
        "coverage": 100
      },
      "lucy.cinema_4.cheer_on_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "nicole.core_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "nicole.additional_ether_damage": {
        "enabled": false,
        "coverage": 100
      },
      "nicole.cinema_6.energy_field_crit_rate": {
        "enabled": false,
        "coverage": 100
      },
      "soukaku.core_fly_the_flag_atk": {
        "enabled": false,
        "coverage": 100
      },
      "soukaku.additional_ice_damage": {
        "enabled": false,
        "coverage": 100
      },
      "soukaku.cinema_4.fly_the_flag_ice_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "yanagi.core_disorder_multiplier_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "yanagi.cinema_4.insight_pen_ratio": {
        "enabled": false,
        "coverage": 100
      },
      "1171.cinema_2_heat_pierce": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.core_morale_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.additional_morale_ice_fire_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.cinema_1_extra_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.cinema_2_rout_stun_and_morale_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "lycaon.core_metal_legs_res_and_other_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "lycaon.additional_graceful_pack_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.core_subjugation_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.cinema_1_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.cinema_2_subjugation_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.cinema_6_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "trigger.core_gap_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "trigger.cinema_1_extra_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "trigger.cinema_2_hunter_eye_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.core_radiant_aegis_atk": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.additional_battle_spirit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.cinema_1_aegis_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.cinema_2_core_atk_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.core_electric_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.additional_toxin_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.cinema_1_core_def_ignore_and_electric_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.ultimate_curtain_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "orphie.core_crosshair_focus_atk": {
        "enabled": false,
        "coverage": 100
      },
      "orphie.additional_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "orphie.cinema_1_crosshair_focus_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "seed.core_vanguard_bright_attack": {
        "enabled": false,
        "coverage": 100
      },
      "seed.cinema_2_encirclement_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.core_dream_song": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.ex_special_darkbreaker_sheer_force": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.additional_long_night_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.cinema_1_dream_song_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.cinema_2_darkbreaker_sheer_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.core_open_meridians_sheer_force": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.additional_stupefaction_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.cinema_1_stupefaction_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.cinema_6_open_meridians_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "1261.core_insight": {
        "enabled": false,
        "coverage": 100
      },
      "1261.cinema_2_assault_crit": {
        "enabled": false,
        "coverage": 100
      },
      "1261.cinema_4_anomaly_damage": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.additional_technical_gap": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.additional_bangboo_barrage": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.cinema_1_aggressive_foresight": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.cinema_2_technical_gap_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "claret.additional_ability_residual_edge": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.core_tiger_roar": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.extra_ability_team_decibel": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.cinema_1_stun_dmg_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.cinema_2_tiger_roar_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.potential_chain_ult_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "yidhari.core_curtain_hp": {
        "enabled": false,
        "coverage": 100
      },
      "yidhari.cinema4_curtain_hp": {
        "enabled": false,
        "coverage": 100
      },
      "ben.additional_shield_crit_rate": {
        "enabled": false,
        "coverage": 100
      },
      "corin_c2_enemy_phys_res": {
        "enabled": false,
        "coverage": 100
      },
      "miyabi_c1_team_buildup": {
        "enabled": false,
        "coverage": 100
      },
      "koleda_potential_team_crit": {
        "enabled": false,
        "coverage": 100
      },
      "anton_c4_team_crit": {
        "enabled": false,
        "coverage": 100
      },
      "grace_extra_shock_damage": {
        "enabled": false,
        "coverage": 100
      },
      "grace_c1_team_energy": {
        "enabled": false,
        "coverage": 100
      },
      "grace_c2_enemy_electric_debuff": {
        "enabled": false,
        "coverage": 100
      },
      "seth_core_teammate_shield": {
        "enabled": false,
        "coverage": 100
      },
      "seth_extra_enemy_anomaly_res": {
        "enabled": false,
        "coverage": 100
      },
      "piper_extra_team_damage": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_potential_team_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_potential_disorder": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_extra_team_erosion": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_c1_enemy_anomaly_damage": {
        "enabled": false,
        "coverage": 100
      },
      "pulchra_extra_trap_followup": {
        "enabled": false,
        "coverage": 100
      },
      "pulchra_cinema_6_trap_all": {
        "enabled": false,
        "coverage": 100
      },
      "anby_zero_core_silverstar_crit": {
        "enabled": false,
        "coverage": 100
      },
      "anby_zero_extra_team_followup": {
        "enabled": false,
        "coverage": 100
      },
      "anby_zero_potential_followup": {
        "enabled": false,
        "coverage": 100
      },
      "alice_c1_enemy_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "alice_c2_team_assault_damage": {
        "enabled": false,
        "coverage": 100
      },
      "banyue_c1_enemy_fire_debuff": {
        "enabled": false,
        "coverage": 100
      },
      "aire_extra_erosion_duration": {
        "enabled": false,
        "coverage": 100
      },
      "aire_ultimate_team_atk": {
        "enabled": false,
        "coverage": 100
      },
      "promethea_core_team_voidflare": {
        "enabled": false,
        "coverage": 100
      },
      "promethea_extra_guilty_presumption": {
        "enabled": false,
        "coverage": 100
      },
      "promethea_c1_extra_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "promia_ice_team_release_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "peiluo_core_stun_duration": {
        "enabled": false,
        "coverage": 100
      },
      "sunbringer_unity_sharp_crit": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.additional_ability_team_stun_vuln": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.additional_ability_infection_zone": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.additional_ability_team_stun_duration": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.cinema_1_enemy_res": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.cinema_2_stun_vulnerability": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.scorch_anomaly_crit_rate": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.scorch_anomaly_crit_dmg_base": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.scorch_anomaly_crit_dmg_additional": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.cinema1_scorch_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "kafka_c1_disorder": {
        "enabled": false,
        "coverage": 100
      },
      "kafka_disorder_crit": {
        "enabled": false,
        "coverage": 100
      },
      "kafka_disorder_stun_vuln": {
        "enabled": false,
        "coverage": 100
      },
      "robin_guard_shield_team_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "robin_c1_team_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "robin_c2_enemy_res": {
        "enabled": false,
        "coverage": 100
      }
    },
    "teammateBuffManualCoverages": {},
    "wEngineEffectCoverages": {},
    "discEffectCoverages": {},
    "subStatAllocationManual": {},
    "resourceUtilization": {},
    "mechanicSettings": {
      "time.comboAlignAbsorbRatio": 0,
      "liuyin.ultimateTargetSlot": 0,
      "liuyin.previousTeammateSlot": 0,
      "yeshuguang.formAxis": 0
    },
    "teamMechanicSettings": {},
    "anomalyUtilizationRates": {},
    "anomalyOpeningGapSeconds": 0,
    "anomalySettlementShares": {},
    "enemy": {
      "hp": 3347324928,
      "stunValue": 17582.7,
      "stunTime": 12.6769,
      "stunCountLock": -1,
      "stunVuln": 1.5,
      "defense": 952.8,
      "level": 70,
      "anomalyCoeff": 1,
      "bossAnomalyCoeff": 1,
      "bossStunGift": 0,
      "shieldCount": 0,
      "energyShield": 0,
      "invincibleTime": 0,
      "battleTime": 180,
      "bodySize": "large",
      "damageResistances": {
        "physical": 0,
        "fire": 0,
        "ice": 0,
        "electric": 0,
        "ether": 0,
        "wind": 0
      },
      "stunResistances": {
        "physical": 0,
        "fire": 0,
        "ice": 0,
        "electric": 0,
        "ether": 0,
        "wind": 0
      },
      "anomalyResistances": {
        "physical": 0,
        "fire": 0,
        "ice": 0,
        "electric": 0,
        "ether": 0,
        "wind": 0
      },
      "weakness": [],
      "kind": "unknown",
      "initialHp": 3347324928,
      "finalHp": 3197252560,
      "defReduction": {
        "identifiable": false,
        "perRowDerivable": true,
        "candidates": [
          0,
          2.83,
          7,
          9.83,
          14,
          16.83,
          21,
          22.83,
          23.83,
          29.83,
          36.83,
          43.83,
          69.83,
          76.83,
          83.83
        ],
        "deliverAs": "perRow",
        "perRowPath": "enemy.observed.defReductionPerRow",
        "spread": 83.833759
      }
    },
    "comboAlignOverrides": {
      "1431": {
        "1431016": 1,
        "1431019": 1
      },
      "1491": {
        "1491007": 0.5554881746513038,
        "1491008": 1
      }
    },
    "stunAxes": [],
    "stunAxisPlans": [],
    "useStunAxis": false,
    "autoYidhariAxis": true,
    "interactionsLocked": false,
    "timeWeightStrategy": "balanced",
    "appliedBoss": null
  },
  "34": {
    "team": [
      {
        "slot": 0,
        "agentId": "1431",
        "cinemaLevel": 2,
        "wEngineId": "14143",
        "wEngineModLevel": 1,
        "potentialLevel": null,
        "driveDisc": {
          "fourPieceSetId": "33500",
          "twoPieceSetId": "32800",
          "thirdTwoPieceSetId": null,
          "mainStats": {
            "4": "atkPct",
            "5": "atkPct",
            "6": "atkPct"
          },
          "subStatAllocation": {
            "atkPct": 13,
            "critDmg": 14,
            "defPct": 2,
            "penFlat": 3,
            "atkFlat": 4,
            "critRate": 13,
            "defFlat": 1,
            "hpPct": 1
          },
          "setCounts": {
            "32800": 2,
            "33500": 4
          }
        },
        "parryCount": 0,
        "blockCount": 0,
        "dodgeCounterCount": 0,
        "chainCountPerStun": 1,
        "basicAttackTimeWeight": 1,
        "dualCounterCount": 0,
        "assaultOrderCount": 0,
        "perfectBlockCount": 0,
        "yixuanInk2Count": 0,
        "yixuanInk3Count": 0,
        "yixuanPerfectBlockCount": 0,
        "yixuanExtremeAssistCount": -1,
        "promiaNiyingCount": 0,
        "tauntCancelCount": 0,
        "thunderTriggerCount": 0,
        "kafkaAriaSharePercent": 0,
        "claretBurialInterruptCount": 0,
        "potentialEnabled": false
      },
      {
        "slot": 1,
        "agentId": "1481",
        "cinemaLevel": 2,
        "wEngineId": "14148",
        "wEngineModLevel": 1,
        "potentialLevel": null,
        "driveDisc": {
          "fourPieceSetId": "33200",
          "twoPieceSetId": "33400",
          "thirdTwoPieceSetId": null,
          "mainStats": {
            "4": "critRate",
            "5": "physicalDmg",
            "6": "energyRegen"
          },
          "subStatAllocation": {
            "atkPct": 7,
            "critRate": 15,
            "hpFlat": 4,
            "critDmg": 18,
            "defPct": 1,
            "defFlat": 2
          },
          "setCounts": {
            "33200": 4,
            "33400": 2
          }
        },
        "parryCount": 0,
        "blockCount": 0,
        "dodgeCounterCount": 1,
        "chainCountPerStun": 1,
        "basicAttackTimeWeight": 1,
        "dualCounterCount": 0,
        "assaultOrderCount": 0,
        "perfectBlockCount": 0,
        "yixuanInk2Count": 0,
        "yixuanInk3Count": 0,
        "yixuanPerfectBlockCount": 0,
        "yixuanExtremeAssistCount": -1,
        "promiaNiyingCount": 0,
        "tauntCancelCount": 0,
        "thunderTriggerCount": 0,
        "kafkaAriaSharePercent": 0,
        "claretBurialInterruptCount": 0,
        "potentialEnabled": false
      },
      {
        "slot": 2,
        "agentId": "1341",
        "cinemaLevel": 0,
        "wEngineId": "14134",
        "wEngineModLevel": 1,
        "potentialLevel": 6,
        "driveDisc": {
          "fourPieceSetId": "33700",
          "twoPieceSetId": "33100",
          "thirdTwoPieceSetId": null,
          "mainStats": {
            "4": "hpPct",
            "5": "hpPct",
            "6": "energyRegen"
          },
          "subStatAllocation": {
            "hpPct": 20,
            "critRate": 3,
            "critDmg": 13,
            "defFlat": 5,
            "hpFlat": 5,
            "atkFlat": 1
          },
          "setCounts": {
            "33100": 2,
            "33700": 4
          }
        },
        "parryCount": 0,
        "blockCount": 0,
        "dodgeCounterCount": 0,
        "chainCountPerStun": 0,
        "basicAttackTimeWeight": 0,
        "dualCounterCount": 0,
        "assaultOrderCount": 0,
        "perfectBlockCount": 0,
        "yixuanInk2Count": 0,
        "yixuanInk3Count": 0,
        "yixuanPerfectBlockCount": 0,
        "yixuanExtremeAssistCount": -1,
        "promiaNiyingCount": 0,
        "tauntCancelCount": 0,
        "thunderTriggerCount": 0,
        "kafkaAriaSharePercent": 0,
        "claretBurialInterruptCount": 0,
        "potentialEnabled": true
      }
    ],
    "globalBuffs": [],
    "teammateBuffSelections": {
      "buff_j8kf2r9m4q": {
        "enabled": false,
        "coverage": 100
      },
      "buff_23620b7000": {
        "enabled": false,
        "coverage": 100
      },
      "buff_v6p3n8x2la": {
        "enabled": false,
        "coverage": 100
      },
      "qianxia.cinema_1.cat_gaze_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "qianxia.cinema_2.aether_curtain_atk_pct": {
        "enabled": false,
        "coverage": 100
      },
      "qianxia.cinema_4.ultimate_team_dmg_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "buff_6646686e01": {
        "enabled": true,
        "coverage": 100
      },
      "buff_81803b7f10": {
        "enabled": true,
        "coverage": 100
      },
      "liuyin.cinema_1.good_review_res_ignore": {
        "enabled": true,
        "coverage": 100
      },
      "liuyin.cinema_2.complaint_damage_bonus": {
        "enabled": true,
        "coverage": 100
      },
      "buff_7a09645b2f": {
        "enabled": true,
        "coverage": 100
      },
      "zhao.additional_ability.dmg_bonus": {
        "enabled": true,
        "coverage": 100
      },
      "zhao.cinema_1.off_field_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "zhao.cinema_2.heal_team_atk_pct": {
        "enabled": false,
        "coverage": 100
      },
      "buff_1f08564414": {
        "enabled": false,
        "coverage": 100
      },
      "buff_ee0be3abab": {
        "enabled": false,
        "coverage": 100
      },
      "buff_ce11acbda2": {
        "enabled": false,
        "coverage": 100
      },
      "buff_a9ab2c0d63": {
        "enabled": false,
        "coverage": 100
      },
      "buff_2c59dfda5b": {
        "enabled": false,
        "coverage": 100
      },
      "nangong_angel_stun_buildup": {
        "enabled": false,
        "coverage": 100
      },
      "nangong_angel_stun_buildup_chain": {
        "enabled": false,
        "coverage": 100
      },
      "buff_883a921c63": {
        "enabled": false,
        "coverage": 100
      },
      "1411.additional_ability.anomaly_damage_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "1411.cinema_1.amplify_additional_ability": {
        "enabled": false,
        "coverage": 100
      },
      "buff_8857e98214": {
        "enabled": false,
        "coverage": 100
      },
      "1411.cinema_6.disorder_multiplier_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.atk_1_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.atk_2_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.atk_3_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "1581.additional_ability.prismatic_buildup": {
        "enabled": false,
        "coverage": 100
      },
      "1581.cinema_1.teammate_anomaly_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "1581.cinema_2.prismatic_anomaly_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "1581.core_passive.refringe_3_anomaly": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.core_andante_atk": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.special_aria_buff": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.cinema_1.enemy_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "yaojiayin.cinema_2.core_andante_atk_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "rina.core_pen_ratio": {
        "enabled": false,
        "coverage": 100
      },
      "rina.additional_electric_damage": {
        "enabled": false,
        "coverage": 100
      },
      "rina.cinema_1.core_pen_ratio_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "rina.cinema_6.electric_damage_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "rina_potential_team_atk_def": {
        "enabled": false,
        "coverage": 100
      },
      "lucy.ex_special_cheer_on": {
        "enabled": false,
        "coverage": 100
      },
      "lucy.cinema_4.cheer_on_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "nicole.core_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "nicole.additional_ether_damage": {
        "enabled": false,
        "coverage": 100
      },
      "nicole.cinema_6.energy_field_crit_rate": {
        "enabled": false,
        "coverage": 100
      },
      "soukaku.core_fly_the_flag_atk": {
        "enabled": false,
        "coverage": 100
      },
      "soukaku.additional_ice_damage": {
        "enabled": false,
        "coverage": 100
      },
      "soukaku.cinema_4.fly_the_flag_ice_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "yanagi.core_disorder_multiplier_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "yanagi.cinema_4.insight_pen_ratio": {
        "enabled": false,
        "coverage": 100
      },
      "1171.cinema_2_heat_pierce": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.core_morale_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.additional_morale_ice_fire_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.cinema_1_extra_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "lighter.cinema_2_rout_stun_and_morale_bonus": {
        "enabled": false,
        "coverage": 100
      },
      "lycaon.core_metal_legs_res_and_other_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "lycaon.additional_graceful_pack_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.core_subjugation_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.cinema_1_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.cinema_2_subjugation_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "qingyi.cinema_6_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "trigger.core_gap_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "trigger.cinema_1_extra_stun_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "trigger.cinema_2_hunter_eye_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.core_radiant_aegis_atk": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.additional_battle_spirit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.cinema_1_aegis_res_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "caesar.cinema_2_core_atk_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.core_electric_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.additional_toxin_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.cinema_1_core_def_ignore_and_electric_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "xixifu.ultimate_curtain_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "orphie.core_crosshair_focus_atk": {
        "enabled": false,
        "coverage": 100
      },
      "orphie.additional_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "orphie.cinema_1_crosshair_focus_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "seed.core_vanguard_bright_attack": {
        "enabled": false,
        "coverage": 100
      },
      "seed.cinema_2_encirclement_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.core_dream_song": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.ex_special_darkbreaker_sheer_force": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.additional_long_night_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.cinema_1_dream_song_res_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "lucia_elowen.cinema_2_darkbreaker_sheer_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.core_open_meridians_sheer_force": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.additional_stupefaction_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.cinema_1_stupefaction_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "pan_yinhu.cinema_6_open_meridians_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "1261.core_insight": {
        "enabled": false,
        "coverage": 100
      },
      "1261.cinema_2_assault_crit": {
        "enabled": false,
        "coverage": 100
      },
      "1261.cinema_4_anomaly_damage": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.additional_technical_gap": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.additional_bangboo_barrage": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.cinema_1_aggressive_foresight": {
        "enabled": false,
        "coverage": 100
      },
      "norma_hollowell.cinema_2_technical_gap_amplify": {
        "enabled": false,
        "coverage": 100
      },
      "claret.additional_ability_residual_edge": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.core_tiger_roar": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.extra_ability_team_decibel": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.cinema_1_stun_dmg_multiplier": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.cinema_2_tiger_roar_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "jufufu.potential_chain_ult_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "yidhari.core_curtain_hp": {
        "enabled": false,
        "coverage": 100
      },
      "yidhari.cinema4_curtain_hp": {
        "enabled": false,
        "coverage": 100
      },
      "ben.additional_shield_crit_rate": {
        "enabled": false,
        "coverage": 100
      },
      "corin_c2_enemy_phys_res": {
        "enabled": false,
        "coverage": 100
      },
      "miyabi_c1_team_buildup": {
        "enabled": false,
        "coverage": 100
      },
      "koleda_potential_team_crit": {
        "enabled": false,
        "coverage": 100
      },
      "anton_c4_team_crit": {
        "enabled": false,
        "coverage": 100
      },
      "grace_extra_shock_damage": {
        "enabled": false,
        "coverage": 100
      },
      "grace_c1_team_energy": {
        "enabled": false,
        "coverage": 100
      },
      "grace_c2_enemy_electric_debuff": {
        "enabled": false,
        "coverage": 100
      },
      "seth_core_teammate_shield": {
        "enabled": false,
        "coverage": 100
      },
      "seth_extra_enemy_anomaly_res": {
        "enabled": false,
        "coverage": 100
      },
      "piper_extra_team_damage": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_potential_team_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_potential_disorder": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_extra_team_erosion": {
        "enabled": false,
        "coverage": 100
      },
      "vivian_c1_enemy_anomaly_damage": {
        "enabled": false,
        "coverage": 100
      },
      "pulchra_extra_trap_followup": {
        "enabled": false,
        "coverage": 100
      },
      "pulchra_cinema_6_trap_all": {
        "enabled": false,
        "coverage": 100
      },
      "anby_zero_core_silverstar_crit": {
        "enabled": false,
        "coverage": 100
      },
      "anby_zero_extra_team_followup": {
        "enabled": false,
        "coverage": 100
      },
      "anby_zero_potential_followup": {
        "enabled": false,
        "coverage": 100
      },
      "alice_c1_enemy_def_reduction": {
        "enabled": false,
        "coverage": 100
      },
      "alice_c2_team_assault_damage": {
        "enabled": false,
        "coverage": 100
      },
      "banyue_c1_enemy_fire_debuff": {
        "enabled": false,
        "coverage": 100
      },
      "aire_extra_erosion_duration": {
        "enabled": false,
        "coverage": 100
      },
      "aire_ultimate_team_atk": {
        "enabled": false,
        "coverage": 100
      },
      "promethea_core_team_voidflare": {
        "enabled": false,
        "coverage": 100
      },
      "promethea_extra_guilty_presumption": {
        "enabled": false,
        "coverage": 100
      },
      "promethea_c1_extra_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "promia_ice_team_release_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "peiluo_core_stun_duration": {
        "enabled": false,
        "coverage": 100
      },
      "sunbringer_unity_sharp_crit": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.additional_ability_team_stun_vuln": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.additional_ability_infection_zone": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.additional_ability_team_stun_duration": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.cinema_1_enemy_res": {
        "enabled": false,
        "coverage": 100
      },
      "roxy.cinema_2_stun_vulnerability": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.scorch_anomaly_crit_rate": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.scorch_anomaly_crit_dmg_base": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.scorch_anomaly_crit_dmg_additional": {
        "enabled": false,
        "coverage": 100
      },
      "phoenix.cinema1_scorch_crit_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "kafka_c1_disorder": {
        "enabled": false,
        "coverage": 100
      },
      "kafka_disorder_crit": {
        "enabled": false,
        "coverage": 100
      },
      "kafka_disorder_stun_vuln": {
        "enabled": false,
        "coverage": 100
      },
      "robin_guard_shield_team_dmg": {
        "enabled": false,
        "coverage": 100
      },
      "robin_c1_team_def_ignore": {
        "enabled": false,
        "coverage": 100
      },
      "robin_c2_enemy_res": {
        "enabled": false,
        "coverage": 100
      }
    },
    "teammateBuffManualCoverages": {},
    "wEngineEffectCoverages": {},
    "discEffectCoverages": {},
    "subStatAllocationManual": {},
    "resourceUtilization": {},
    "mechanicSettings": {
      "time.comboAlignAbsorbRatio": 0,
      "liuyin.ultimateTargetSlot": 0,
      "liuyin.previousTeammateSlot": 0,
      "yeshuguang.formAxis": 0
    },
    "teamMechanicSettings": {},
    "anomalyUtilizationRates": {},
    "anomalyOpeningGapSeconds": 0,
    "anomalySettlementShares": {},
    "enemy": {
      "hp": 3347324928,
      "stunValue": 17582.7,
      "stunTime": 18.0539,
      "stunCountLock": -1,
      "stunVuln": 1.5,
      "defense": 952.8,
      "level": 70,
      "anomalyCoeff": 1,
      "bossAnomalyCoeff": 1,
      "bossStunGift": 0,
      "shieldCount": 0,
      "energyShield": 0,
      "invincibleTime": 0,
      "battleTime": 180,
      "bodySize": "large",
      "damageResistances": {
        "physical": 0,
        "fire": 0,
        "ice": -15,
        "electric": 0,
        "ether": 0,
        "wind": 0
      },
      "stunResistances": {
        "physical": 0,
        "fire": 0,
        "ice": 0,
        "electric": 0,
        "ether": 0,
        "wind": 0
      },
      "anomalyResistances": {
        "physical": 0,
        "fire": 0,
        "ice": 0,
        "electric": 0,
        "ether": 0,
        "wind": 0
      },
      "weakness": [],
      "kind": "unknown",
      "initialHp": 3347324928,
      "finalHp": 3175077914,
      "defReduction": {
        "identifiable": false,
        "perRowDerivable": true,
        "candidates": [
          0,
          2.83,
          9.42,
          10.26,
          22.83,
          62.83
        ],
        "deliverAs": "perRow",
        "perRowPath": "enemy.observed.defReductionPerRow",
        "spread": 62.833757
      }
    },
    "comboAlignOverrides": {
      "1431": {
        "1431016": 1,
        "1431019": 0.65
      }
    },
    "stunAxes": [],
    "stunAxisPlans": [],
    "useStunAxis": false,
    "autoYidhariAxis": true,
    "interactionsLocked": false,
    "timeWeightStrategy": "balanced",
    "appliedBoss": null
  }
} as const

const environment = { group: 'outOfCombat', key: '环境', value: '训练木桩 · 180s · 无失衡轴', unit: '' } as const
const yeForm = { group: 'inCombat', key: '叶形态', value: 'auto · full', unit: '' } as const
const qianMoves = { group: 'inCombat', key: '千夏逐招合轴', value: '泡泡糖第二段 0.916s；特别拍照 100%', unit: '' } as const

// @fact ui:叶瞬光人工板/默认引擎 口径: 四个点位只保存正式 scene 与标准逐招/综合吸收设置，不依赖测试侧 interactionOverrides；详情重放总伤必须逐位等于存档 DPS×180 | 据 用户@2026-12-03 + B27/B31/B33/B34正式路径复算 | 验 src/composables/__tests__/yeshuguangBoard.test.ts | 锚 src/data/yeshuguangBoardData.ts#yeshuguangBoardPoints | 信 确认
// ⟳复核: 引擎时间账、正式交互拆分或任一点位输入变化后，必须重放四点并更新存档 DPS；B34 的 65% 不外推 | 到期 2027-03-31
export function yeshuguangBoardPoints(base: PointScene['base']): BoardPoint[] {
  return [
    {
      id: 'yeshuguang-liuyin-qianxia-b27', mainAgentId: '1431', teammates: ['1481', '1491'], versionNodeId: '',
      label: '叶琉千 · B27 默认引擎', dps: DAMAGE.B27 / 180, dpsDeviation: 0,
      scene: { base, delta: DELTAS['27'] },
      params: [environment, { group: 'outOfCombat', key: '配装', value: 'B27 实战 fixture · 叶C2 / 琉音C2 / 千夏C1', unit: '' }, yeForm,
        { group: 'inCombat', key: '综合吸收', value: '0', unit: '' },
        { group: 'inCombat', key: '叶逐招合轴', value: '定风波 100% / 归尘 100%', unit: '' }, qianMoves],
      adjustments: ['引擎 209.903M；实战 211.714M（-0.86%）', '正式交互输入；不使用测试侧 parryNoFollowUpCount override'],
      derivedFrom: null, note: '默认引擎与结果页逐招设置；综合吸收为0，不按总伤反调。', createdAt: '2026-12-03', dpsSource: 'engine',
    },
    {
      id: 'yeshuguang-liuyin-zhao-b31', mainAgentId: '1431', teammates: ['1481', '1341'], versionNodeId: '',
      label: '叶琉照 · B31 默认引擎', dps: DAMAGE.B31 / 180, dpsDeviation: 0,
      scene: { base, delta: DELTAS['31'] },
      params: [environment, { group: 'outOfCombat', key: '配装', value: 'B31 实战 fixture · 叶C2 / 琉音C2 / 照C0', unit: '' }, yeForm,
        { group: 'inCombat', key: '综合吸收残差', value: '0', unit: '' },
        { group: 'inCombat', key: '叶逐招合轴', value: '定风波 100% / 归尘 100%', unit: '' }],
      adjustments: ['引擎 183.304M；实战 179.430M（+2.16%）', '照保持默认 NET 近零前台；不额外累加合轴秒数'],
      derivedFrom: null, note: '默认引擎与结果页逐招设置；综合吸收残差为零。', createdAt: '2026-12-03', dpsSource: 'engine',
    },
    {
      id: 'yeshuguang-qianxia-zhao-b33', mainAgentId: '1431', teammates: ['1491', '1341'], versionNodeId: '',
      label: '叶千照 · B33 默认引擎', dps: DAMAGE.B33 / 180, dpsDeviation: 0,
      scene: { base, delta: DELTAS['33'] },
      params: [environment, { group: 'outOfCombat', key: '配装', value: 'B33 实战 fixture · 叶C2 / 千夏C1 / 照C0', unit: '' }, yeForm,
        { group: 'inCombat', key: '综合吸收残差', value: '0', unit: '' },
        { group: 'inCombat', key: '叶逐招合轴', value: '定风波 100% / 归尘 100%', unit: '' }, qianMoves],
      adjustments: ['引擎 151.259M；实战 150.072M（+0.79%）', '千夏特别拍照已接入正式执行行与团队预算'],
      derivedFrom: null, note: '默认引擎与结果页逐招设置；综合吸收残差为零。', createdAt: '2026-12-03', dpsSource: 'engine',
    },
    {
      id: 'yeshuguang-liuyin-zhao-b34', mainAgentId: '1431', teammates: ['1481', '1341'], versionNodeId: '',
      label: '叶琉照 · B34 默认引擎', dps: DAMAGE.B34 / 180, dpsDeviation: 0,
      scene: { base, delta: DELTAS['34'] },
      params: [environment, { group: 'outOfCombat', key: '配装', value: 'B34 实战 fixture · 叶C2 / 琉音C2 / 照C0', unit: '' }, yeForm,
        { group: 'inCombat', key: '综合吸收残差', value: '0', unit: '' },
        { group: 'inCombat', key: '叶逐招合轴', value: '定风波 100% / 归尘 65%（单场档）', unit: '' }],
      adjustments: ['引擎 177.177M；实战 172.251M（+2.86%）', '归尘 65% 只用于本样本正式交互拆分下的展示，不外推为队伍常数'],
      derivedFrom: 'yeshuguang-liuyin-zhao-b31', note: '与 B31 同队另一样本；仅单场逐招档不同。', createdAt: '2026-12-03', dpsSource: 'engine',
    },
  ]
}
