import type { MechanicSetting } from '@/types/resource'
import { mechanicSettingReader } from '@/utils/mechanicSettingCfg'
import { DEFAULT_CHAIN_IN_WINDOW_COVERAGE, DEFAULT_INSCRIPTION_BASIC_TIME_SHARE, MAIM_PRIORITY_BIAS_SETTING_ID } from './constants'

export const settings: MechanicSetting[] = [
  {
    id: MAIM_PRIORITY_BIAS_SETTING_ID,
    label: '毁伤归属优先度',
    description: '0% 按残痕积累贡献比例分配；100% 按模块自报的毁伤倍率档位优先分配。',
    default: 100,
    min: 0,
    max: 100,
    step: 1,
    suffix: '%',
  },
  {
    id: 'claret.cleaveSpecialCount',
    label: '克拉蕾斩金断铁（短按E）次数',
    description: '手法：失衡外离散的短按E 结算残痕（命中残痕敌 → 1 次毁伤）。'
      + '**默认 0**（用户口径 2026-10-09：「不需要斩金断铁，只打葬血强袭」）——轴模式下若要打就在此填，或由轴带入。'
      + '每次占前台 0.567s（上挑）+ 0.649s（横斩）= 1.216s，两段都进伤害/失衡/喧响。',
    default: 0,
    min: 0,
    max: 20,
    step: 1,
    suffix: '次',
  },
  {
    id: 'claret.bloodBurialCount',
    label: '克拉蕾葬血强袭（长按E）声明次数',
    description: '**声明**要打几次葬血强袭——它只决定「前几次由你指定」，**不是结算上限**：'
      + '剩余残痕层数一律由葬血强袭**自动补足打完**（用户口径 2026-10-09「剩下的自动用葬血强袭打完」'
      + '「这个滑块限制就很背离计算逻辑了」）。每次占前台 2.884s（入场上挑 0.567s + 三连横斩 2.317s），'
      + '由折叠环自然挤平A。默认 0 = 全部交给自动补足（想表达「打不到残痕敌人」请用残痕覆盖率）。',
    default: 0,
    min: 0,
    max: 20,
    step: 1,
    suffix: '次',
  },
  {
    id: 'claret.gashCoverage',
    label: '克拉蕾残痕覆盖率',
    description: '命中残痕状态敌人的覆盖率，默认 100%。',
    default: 100,
    min: 0,
    max: 100,
    step: 1,
    suffix: '%',
  },
  {
    id: 'claret.inscriptionBasicTimeShare',
    label: '克拉蕾·猩红铭刻平A时间占比',
    description: '两态平A不是同一套招式（用户口径 2026-09-11）：常态只能打血锻四式（基准 345.21%/s、残痕 100%/s、锐能 3.0/s），猩红铭刻下打锻星（基准 531.88%/s、残痕 120%/s、锐能 0）。**0%（默认）= 由锐能账本推导**：锐能总量 = 进场 60 + 终结技 10/次 → 可进场次数 → 常态补缺口所需秒数（缺口 ÷ 3.0/s）；填 1–100 则按该值手动覆盖。',
    default: DEFAULT_INSCRIPTION_BASIC_TIME_SHARE,
    min: 0,
    max: 100,
    step: 5,
    suffix: '%',
  },
  {
    id: 'claret.chainInWindowCoverage',
    label: '克拉蕾·铭刻窗口内连携占比',
    description: '总额口径（用户 2026-09-11 裁决：不算每窗摊多少连携）：铭刻总时间 = 轮数×16s + 总延长秒，总延长秒 = 连携×2s/次 + (连携+终结)动作时长×本系数。默认 100% = 停表完全不消耗窗口（raw「发动期间，[猩红铭刻]持续时间不再减少」）；若实测停表不满，调低该值即可按比例缩减这部分白送时长。击杀延长（3s/ICD）**已裁决不建模**（单挑 Boss、不算小怪，用户 2026-10-26）。',
    default: DEFAULT_CHAIN_IN_WINDOW_COVERAGE * 100,
    min: 0,
    max: 100,
    step: 5,
    suffix: '%',
  },
]

export const cfgSetting = mechanicSettingReader(() => settings)
