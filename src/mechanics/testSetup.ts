import { ensureAllAgentMechanics } from './ensure'

// Vitest 会等待 setup 模块求值；每个测试 worker 在导入测试文件前完成全量注册。
await ensureAllAgentMechanics()
