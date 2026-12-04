import { toRaw } from 'vue'

/** 对象身份 → 序号（目录数据进缓存键用；WeakMap 不阻止回收）。 */
const memoIdentity = new WeakMap<object, number>()
let memoIdentitySeq = 0

/** 跨 calcOutput 与填充缓存共用的目录身份单一来源。 */
export function identityOf(o: unknown): number {
  if (o === null || typeof o !== 'object') return 0
  const raw = toRaw(o)
  let id = memoIdentity.get(raw)
  if (id === undefined) { id = ++memoIdentitySeq; memoIdentity.set(raw, id) }
  return id
}
