import type { CharacterResourceResult } from '@/types/resource'

/** 摘要、总览与资源卡取同一快照；自然回复为零不改变命破的资源类型。 */
export function primaryResourceOf(result: CharacterResourceResult, specialty?: string) {
  const sharp = result.sharpnessSource
  if (sharp || specialty === 'sharpen') {
    return {
      label: '锐能' as const,
      total: sharp?.total ?? null,
      executedEx: sharp ? result.executions.reduce((n, row) => n + (row.moveId === sharp.exMoveId ? row.count : 0), 0) : null,
    }
  }
  return {
    label: result.isFlashUser || specialty === 'rupture' ? '闪能' as const : '能量' as const,
    total: result.energySource.total,
    executedEx: result.executedExSpecialCount,
  }
}
