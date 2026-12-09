import {
  computeTeamGoldPareto,
  type TeamGoldDamagePoint,
  type TeamGoldParetoResult,
} from './teamGoldPareto'

export type TeamGoldPointMode = 'exact' | 'preview'

/** N 队 × M 金展开后的完整配置描述；config 的具体形状由调用方与回调约定。 */
export interface TeamGoldConfigDescription<TConfig = unknown> {
  teamId: string
  configId: string
  goldCost: number
  config: TConfig
}

/** 点生成回调只负责评估；身份、金数与来源 config 始终取自输入描述。 */
export interface TeamGoldPointEvaluation {
  teamTotalDamage: number
  mode: TeamGoldPointMode
}

export type TeamGoldAdapterPoint<
  TConfig = unknown,
  TEvaluation extends TeamGoldPointEvaluation = TeamGoldPointEvaluation,
> = TeamGoldDamagePoint & { config: TConfig } & TEvaluation

export type TeamGoldPointGenerator<
  TConfig,
  TEvaluation extends TeamGoldPointEvaluation = TeamGoldPointEvaluation,
> = (description: TeamGoldConfigDescription<TConfig>) => Promise<TEvaluation>

export interface TeamGoldPointGenerationOptions {
  /** 同时等待中的回调数；必须为正安全整数。 */
  concurrency?: number
}

export const DEFAULT_TEAM_GOLD_POINT_CONCURRENCY = 6

function assertRecord(value: unknown, label: string): asserts value is Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new TypeError(`${label} 必须是对象`)
  }
}

function validateIdentityAndGold(point: Record<string, unknown>, label: string): void {
  for (const field of ['teamId', 'configId'] as const) {
    const value = point[field]
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new TypeError(`${label}.${field} 必须是非空字符串，实际为 ${String(value)}`)
    }
  }
  const goldCost = point.goldCost
  if (typeof goldCost !== 'number' || !Number.isSafeInteger(goldCost) || goldCost < 0) {
    throw new TypeError(`${label}.goldCost 必须是非负安全整数，实际为 ${String(goldCost)}`)
  }
}

function validateDamage(point: Record<string, unknown>, label: string): void {
  const damage = point.teamTotalDamage
  if (typeof damage !== 'number' || !Number.isFinite(damage) || damage < 0) {
    throw new TypeError(`${label}.teamTotalDamage 必须是有限非负数，实际为 ${String(damage)}`)
  }
}

function validateDescription(point: unknown, index: number): asserts point is TeamGoldConfigDescription {
  const label = `configs[${index}]`
  assertRecord(point, label)
  validateIdentityAndGold(point, label)
  if (!('config' in point)) throw new TypeError(`${label}.config 必须存在`)
}

function validateEvaluation(point: unknown, index: number): asserts point is TeamGoldPointEvaluation {
  const label = `points[${index}]`
  assertRecord(point, label)
  if (point.mode !== 'exact' && point.mode !== 'preview') {
    throw new TypeError(`${label}.mode 必须是 exact 或 preview，实际为 ${String(point.mode)}`)
  }
  validateDamage(point, label)
}

function validateExactPoint(point: unknown, index: number): void {
  const label = `points[${index}]`
  assertRecord(point, label)
  if (point.mode !== 'exact') {
    throw new TypeError(`${label}.mode 必须是 exact；preview 或缺失 mode 不得进入 exact P0`)
  }
  validateIdentityAndGold(point, label)
  validateDamage(point, label)
}

/**
 * 用注入回调生成 P0 点结构超集，不连接引擎或 Worker。
 *
 * 所有描述先校验再启动回调；结果按下标落槽，因此完成顺序不影响输入顺序与来源归属。
 * 任一回调失败时停止领取新任务，等待已在途的回调 settled 后原样抛出首个错误，
 * Promise 不会解析出部分点集。无缓存、无重试、无真实性能语义。
 */
export async function generateTeamGoldAdapterPoints<
  TConfig,
  TEvaluation extends TeamGoldPointEvaluation = TeamGoldPointEvaluation,
>(
  configs: readonly TeamGoldConfigDescription<TConfig>[],
  generatePoint: TeamGoldPointGenerator<TConfig, TEvaluation>,
  options: TeamGoldPointGenerationOptions = {},
): Promise<Array<TeamGoldAdapterPoint<TConfig, TEvaluation>>> {
  const concurrency = options.concurrency ?? DEFAULT_TEAM_GOLD_POINT_CONCURRENCY
  if (!Number.isSafeInteger(concurrency) || concurrency <= 0) {
    throw new TypeError(`concurrency 必须是正安全整数，实际为 ${String(concurrency)}`)
  }
  if (!Array.isArray(configs)) throw new TypeError('configs 必须是数组')
  if (typeof generatePoint !== 'function') throw new TypeError('generatePoint 必须是函数')
  configs.forEach(validateDescription)

  const results: Array<TeamGoldAdapterPoint<TConfig, TEvaluation> | undefined> = new Array(configs.length)
  let nextIndex = 0
  let failed = false
  let firstError: unknown

  const worker = async (): Promise<void> => {
    while (!failed) {
      const index = nextIndex
      nextIndex += 1
      if (index >= configs.length) return
      const source = configs[index]!
      try {
        const generated = await generatePoint(source)
        validateEvaluation(generated, index)
        // 展开扩展字段后重写规范字段，回调不能篡改输入来源归属。
        results[index] = {
          ...generated,
          teamId: source.teamId,
          configId: source.configId,
          goldCost: source.goldCost,
          config: source.config,
          teamTotalDamage: generated.teamTotalDamage,
          mode: generated.mode,
        } as TeamGoldAdapterPoint<TConfig, TEvaluation>
      } catch (error) {
        if (!failed) {
          failed = true
          firstError = error
        }
      }
    }
  }

  const workerCount = Math.min(concurrency, configs.length)
  await Promise.all(Array.from({ length: workerCount }, () => worker()))
  if (failed) throw firstError
  return results as Array<TeamGoldAdapterPoint<TConfig, TEvaluation>>
}

/**
 * fail-closed 的 exact 转换：先验证全部点，再返回保留扩展字段的新数组。
 * preview、缺 mode、非法身份/金数/伤害均在调用 P0 之前失败。
 */
export function toExactTeamGoldParetoPoints<T extends TeamGoldAdapterPoint>(
  points: readonly T[],
): Array<T & { mode: 'exact' }> {
  if (!Array.isArray(points)) throw new TypeError('points 必须是数组')
  points.forEach(validateExactPoint)
  return [...points] as Array<T & { mode: 'exact' }>
}

/** 仅把已经通过完整 exact 转换的点集送入 P0。 */
export function computeExactTeamGoldPareto<T extends TeamGoldAdapterPoint>(
  points: readonly T[],
): TeamGoldParetoResult<T & { mode: 'exact' }> {
  return computeTeamGoldPareto(toExactTeamGoldParetoPoints(points))
}
