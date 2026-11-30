import { formatSetupCode, parseSetupCode } from '@/utils/setupCode'

/** 自由对比主体模板只暴露求值器已有的配置码能力，不引入第二套求值输入。 */
export interface FreeCompareSubjectInput {
  agentId: string
  /** 影画 0–6 */
  cinema: number
  /** 专武精炼 1–5；0 = 无专武（沿用引擎的自动下位规则） */
  wengine: number
}

export interface CurrentSubjectSnapshot {
  agentId: string
  cinemaLevel: number
  wEngineId: string
  wEngineModLevel: number
}

/** 旧系列/预设的配置码 → 主体草稿；非法旧值返回 null，绝不悄悄改成 01。 */
export function subjectFromCode(agentId: string, code: string): FreeCompareSubjectInput | null {
  const parsed = parseSetupCode(code)
  return parsed && agentId ? { agentId, cinema: parsed.cinema, wengine: parsed.wengine } : null
}

/** 主体草稿 → 原系列配置码；A/B 与手填系列因此得到完全相同的 FreeCompareInput。 */
export function subjectToCode(subject: FreeCompareSubjectInput | null): string | null {
  if (!subject?.agentId) return null
  const code = `${subject.cinema}${subject.wengine}`
  const parsed = parseSetupCode(code)
  return parsed ? formatSetupCode(parsed) : null
}

/**
 * 当前队伍 → 自由对比可表达的主体。非专武没有对应配置码，明确按既有「无专武·自动下位」档读取，
 * 不把任意音擎 id 偷运进 FreeCompareInput（那需要改引擎，超出本任务边界）。
 */
export function subjectFromCurrent(
  current: CurrentSubjectSnapshot | undefined,
  signatureWEngineId: string | null,
): FreeCompareSubjectInput | null {
  if (!current?.agentId) return null
  const usingSignature = !!signatureWEngineId && current.wEngineId === signatureWEngineId
  const subject: FreeCompareSubjectInput = {
    agentId: current.agentId,
    cinema: current.cinemaLevel,
    wengine: usingSignature ? current.wEngineModLevel : 0,
  }
  return subjectToCode(subject) ? subject : null
}

export const FREE_COMPARE_ADVANCED_SECTIONS = ['series', 'scene', 'model', 'display'] as const

/** sessionStorage 坏数据/旧版本只回落到默认折叠，不让输入页白屏。 */
export function parseAdvancedSections(raw: string | null): string[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return [...new Set(value.filter((x): x is string =>
      typeof x === 'string' && (FREE_COMPARE_ADVANCED_SECTIONS as readonly string[]).includes(x),
    ))]
  } catch {
    return []
  }
}
