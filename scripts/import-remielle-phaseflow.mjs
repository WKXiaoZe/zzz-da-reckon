/* 录入客户端实测的蕾米埃尔相变时流后台招式（catalog 原始数据源没有这三招）。
 * 来源：/mnt/f/zzz_upgrade/_reverse_engineering/docs/CONTRACT-remielle-phaseflow.md
 * 只录 1581023/24 的 Lv12 整轮聚合倍率；1581025 按契约明确不建模。
 * 次数与剔除25后的 0.636/0.364 期望分配住在 src/mechanics/agents/remielle.ts，不在本脚本写死执行行。
 */
import fs from 'node:fs'

const contractPath = '/mnt/f/zzz_upgrade/_reverse_engineering/docs/CONTRACT-remielle-phaseflow.md'
const catalogUrl = new URL('../public/static/catalog.json', import.meta.url)
const contract = fs.readFileSync(contractPath, 'utf8')
for (const evidence of ['406.700%', '567.400%', '325.300%', '1 次 / 12.7 s', '1581025 不用建模']) {
  if (!contract.includes(evidence)) throw new Error(`契约缺少预期证据：${evidence}`)
}

const label = (zhCN, en) => ({ zhCN, en })
const aggregateMove = (id, stack, damage, daze) => ({
  id,
  name: label(`相变时流攻击（${stack}层·整轮）`, `Phase Flow Attack (${stack}-Stack, whole sequence)`),
  skillType: 'special',
  rows: [
    { id: 'damage', label: label('整轮伤害倍率', 'Whole-sequence Damage Multiplier'), kind: 'damageMultiplier', values: [damage], damageBasis: 'atk', damageElement: 'lumiflux' },
    { id: 'daze', label: label('整轮失衡倍率', 'Whole-sequence Daze Multiplier'), kind: 'daze', values: [daze], damageBasis: 'atk' },
  ],
  timeType: 'normal',
  actionTime: 0,
  damageElement: 'lumiflux',
})
const phaseMoves = [
  aggregateMove('1581023', 2, 406.7, 567.4),
  aggregateMove('1581024', 1, 325.3, 567.4),
]

const catalog = JSON.parse(fs.readFileSync(catalogUrl, 'utf8'))
const skills = catalog.agentSkills.find(s => s.agentId === '1581')
if (!skills) throw new Error('catalog 缺少蕾米埃尔(1581) 技能表')
const special = skills.categories.find(c => c.id === 'special')
if (!special) throw new Error('蕾米埃尔(1581) 缺少 special 分类')
const ids = new Set(phaseMoves.map(m => m.id))
special.moves = [...special.moves.filter(m => !ids.has(m.id)), ...phaseMoves]
fs.writeFileSync(catalogUrl, `${JSON.stringify(catalog)}\n`)
console.log('蕾米埃尔相变时流：写入 1581023=406.7%/567.4%，1581024=325.3%/567.4%（Lv12 整轮，后台 0s）；1581025 不录')
