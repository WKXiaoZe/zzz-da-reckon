STATUS: hand_back
HAND_BACK_REASON: CNBetaWin3.5.0 的 AnomalyGauge.be_hit、AnomalyHitEvent.ctx、overwrite predecessor 与 DoT tick 入口/字段/时钟尚未形成同版闭合证据；继续需要新的同版静态证据或超出本 worker Boundary 的运行时工作，不能写 pin/runtime/archive。
<!-- zc-report
{
  "version": 1,
  "task": "disorder-direct-hook-binary-evidence",
  "mode": "candidate",
  "status": "promotion_blocked",
  "files": [],
  "stopGates": [
    {
      "id": "direct-anomaly-entry",
      "state": "blocked",
      "reason": "No verified 3.5.0 be_hit RVA/prologue, evt ctx, HitContext.result, argument-direction and field-identity chain.",
      "evidence": ["scripts/experiments/disorder/direct-hook-binary-evidence.md"],
      "marker": "DIRECT_ENTRY_UNRESOLVED"
    },
    {
      "id": "predecessor-and-dot-tick",
      "state": "blocked",
      "reason": "No direct overwrite predecessor instance/seq producer or DoT tick id/phase/clock producer was established.",
      "evidence": ["scripts/experiments/disorder/direct-hook-binary-evidence.md"],
      "marker": "PREDECESSOR_TICK_UNRESOLVED"
    }
  ]
}
-->

# Disorder direct-hook：离线二进制与旧版模式核验（第 3/3 线）

## 0. 技术结论与边界

- **DIRECT_ENTRY_UNRESOLVED / PREDECESSOR_TICK_UNRESOLVED。** 当前不能从“已验证 direct 入口”取得 `predecessor_result_seq`、`last/next tick event id` 或直接 `tick phase`，因为目标异常覆盖与 DoT tick 的 3.5.0 direct 入口本身未证实。这是“现有证据不足，不能实施”，**不是证明引擎不存在这些函数或字段**。
- 本轮只读 PE/旧版源码/既有同版转储与调用边；未启动或注入游戏、未实战采集、未修改 archive/runtime/pins、未 commit/push。没有猜测 RVA 或字段偏移，也没有把时间邻近、同 target/order/result_ptr 当因果。
- 3.4.2/3.4.4/3.4.5 的值只用于否定错误承接和定位旧模式，未当作 3.5.0 证据。现有 3.5.0 modifier attach/remove/move/expire 是生命周期边，不是 predecessor 或 DoT tick id/phase 生产者。

## 1. 真实 3.5.0 图像身份（已证实）

现有工具配置 `tools/crossver_345.py:51-56` 给出 `350 = F:\zzz_upgrade\baseline-CNBetaWin3.5.0\GameAssembly.dll`；`tools/client-pin.json:27-34` 固定同版 SHA/PE/字节数。WSL 实际路径与本轮实测：

| 项 | 实测值 |
|---|---|
| path | `/mnt/f/zzz_upgrade/baseline-CNBetaWin3.5.0/GameAssembly.dll` |
| PE signature | `50 45 00 00` |
| TimeDateStamp | `0x6B088AD3` |
| SizeOfImage | `0x23C3C000` |
| file bytes | `589813536` |
| SHA-256 | `315ba69330ebc3566391558c77926c9a90873788d2a9ce0e2521f0aa8f758742` |

三项均与 `tools/client-pin.json:27-34` 和 `_kaysan_build/patch/src/pins350.zig:32-39` 一致；不是 `kaysan-rederive/mock/**/GameAssembly.dll`，也不是 logger DLL。当前 `/mnt/f/3.2/GameAssembly.dll` 已变为 `TimeDateStamp=0x6B11CA99`、`SizeOfImage=0x23F44000`、`bytes=592952616`（3.5.1），所以任何复跑都必须显式使用上述 baseline，不能用 live 路径。

实际命令 C1（exit 0；完整 here-doc 见附录 A）逐文件 `open(...,'rb')` 解析 PE，并仅对 baseline 3.5.0 全文件流式 SHA-256。关键原始输出：

```text
{"SizeOfImage":"0x23C3C000","TimeDateStamp":"0x6B088AD3","bytes":589813536,"path":"/mnt/f/zzz_upgrade/baseline-CNBetaWin3.5.0/GameAssembly.dll","sha256":"315ba69330ebc3566391558c77926c9a90873788d2a9ce0e2521f0aa8f758742"}
{"SizeOfImage":"0x23F44000","TimeDateStamp":"0x6B11CA99","bytes":592952616,"path":"/mnt/f/3.2/GameAssembly.dll"}
```

## 2. 旧版模式与负证据

### 2.1 旧 pin 的归属与跨版负匹配

- `_kaysan_build/patch/src/pins.zig:1,28-44` 明确旧契约属于 **CNBetaWin3.4.2**；`pins.zig:230-248` 给出旧 `AnomalyGauge.class=CIJJGBIPHCP`、`be_hit=BGMFDDDGNKE @ 0x1A5FDB20`、`AnomalyHitEvent.ctx +0x20`。`pins.zig:254-257` 的旧 `HitContext.result` 也是 `+0x20`。这些都不是 3.5.0 值。
- `_kaysan_build/patch/src/pins345.zig:297-315` 的 3.4.5 `be_hit_rva=0`、`ctx=0xffff`；3.5.0 同样在 `pins350.zig:422-440` 为空/哨兵。因此没有可合法承接的 3.4.5 异常 pin。
- `kaysan-rederive/pins_bridge_344.json:273-280`：`AnomalyGauge_be_hit`、`rva342=442489632`（即 `0x1A5FDB20`）、`verdict=no-344-match`；`kaysan-rederive/resign.json:591-596`：`verdict=no_signature`。这否定“已有 rederive 已定位 3.4.4”的前提。

实际命令 C2（exit 0；完整 here-doc 见附录 B）从旧 `pins.h` 读取 64 字节指纹并按 PE section 映射读取三版同一旧 RVA。指纹 `len=64`、SHA-256=`9b59adf97f1b9382b4554a4896db52bfce361c1fc90ad6035175353f6fd57d0c`。结果：

| 图像 | 旧 RVA `0x1A5FDB20` 的 64B 是否等于旧指纹 | 实测前缀/说明 |
|---|---:|---|
| 3.4.4 | false | `fbffff4c89f9e8255141e6498b473848` |
| 3.4.5 | false | `85c9743d4889da4989f84989f14883c4` |
| 3.5.0 baseline | false | `4e09000031d241b001e822023700488bbe`；旧前缀应为 `41574156565755534883ec78440f2944` |

故未执行旧 RVA 平移，也未把 prologue 相似性提升为函数身份。

### 2.2 旧 `damage_anomaly.c` 能证明什么、不能证明什么

- 旧探针的 ABI/链路仅是旧版线索：`damage_anomaly.c:41-48,61-73` 记录 `this=RCX`、`evt=RDX`，再读 `evt+ctx -> ctx -> result_ptr`；`:99-105` 要 64B 指纹与指定 12B prologue。3.5.0 没有对应已验证字节，所以不能宣称 3.5.0 参数方向或 prologue。
- 旧文件自己说明 `result_ptr` pooled/reused（`:11-13`），并用最近 elapsed/浮点做 join；本任务禁止把这种 join 当 direct。`:64,81-88` 的时钟是 logger `GetTickCount64()-started` 和 `thaumiel_log_next_order()`，不是游戏 DoT tick phase。
- 该探针是 per-hit gauge receiver，不是 overwrite predecessor 或 DoT tick 生命周期入口；即使未来定位 gauge，也仍须另证 predecessor 与 tick，不能自动派生。

## 3. 3.5.0 同版证据与未闭合项

### 3.1 既有同版调用边（本轮复核原始输出，未重扫）

既有 `_scratch/dispatch/disorder-direct-20261202/out/report.md:59-64` 记录收窄静态重跑 exit 0；原始 `out/runs/p3-static-retry/stdout.bin:90-93` 在当时 `/mnt/f/3.2/GameAssembly.dll` 上核对 `0x6B088AD3/0x23C3C000`，仅测到三条 E8：

```text
0x1B3E0981 -> 0x1CC1C230  UIWeakPanelWidgetWidgetController.OnElementAbnormalLockStateChange
0x1B3E1AC2 -> 0x1CC1B1E0  UIWeakPanelWidgetWidgetController.OnEvtChangeElementAbnormalAccumulation
0x1B3E3B62 -> 0x1CC1A5F0  UIWeakPanelWidgetWidgetController.OnElementAbnormalTriggered
```

三者都是 UI 回调，不是 Disorder overwrite/DoT tick 结算。零 E8 的其他候选也不能解释为“无调用”（可能虚调用/invoker）。同版转储记录为 `/mnt/f/3.2/Combat Logs/.diagnostics/2026-11-29 20.30.24/il2cpp-v7.tsv`，既有报告 `:6-7` 固定其 SHA-256=`f13f0f80c1e3e8d2a8fd70dad04d2732c6eb796e3906808bdc0be3fd0bbc2c50`；本轮未重算该 148MB 转储哈希，也未消费任何实战数据。

### 3.2 最小未解析结构（全部必须补齐才可实施）

| 目标 | 当前 3.5.0 证据 | 仍缺的直接证据 |
|---|---|---|
| `AnomalyGauge.be_hit` | `pins350.zig:422-427`：`class_name/method=""`、`rva=0`；`:47-77` 仍 unresolved，`:41-43` 总 `resolved=false` | 同版函数身份、入口 RVA、完整可 detour prologue、调用边、RCX/RDX 参数方向；不能由旧 `params=1` 或函数形状推断 |
| `AnomalyHitEvent.ctx` | `pins350.zig:437-440`：`class_name=""`、`ctx=0xffff` | evt 实例身份、ctx 字段的同版读写指令与类型；旧 `+0x20` 不可承接 |
| `HitContext.result` | `pins350.zig:446-449`：`class_name=""`、`result=0xffff` | 同版 result 字段读写边、pooled 生命周期与 direct event 关联；旧 `+0x20` 不可承接 |
| overwrite predecessor | 既有同版调查 `out/report.md:41-53` 的 event id/target/victim/new instance 均不可得 | 覆盖结算调用边、被覆盖异常实例身份、旧实例到 `anomaly result_seq` 的唯一生成/绑定点及作用域；禁止最近 apply/target/order 猜测 |
| DoT tick id / last/next | `state_hook.c:103-178` 仅 attach/move/expire/detach；`statelog350.zig:902-941` 仅安装 attach/remove/move/expire | DoT 结算入口、tick 实例/序号生成点、last/next 指针或序号的读取方向与唯一性作用域 |
| direct tick phase / clock | 旧 gauge 的 GetTickCount64/order 不是游戏相位；现有生命周期 hook 无 phase | 结算时实际读取的游戏时钟字段、单位、相位语义、reset/null/censor 规则与时钟来源调用边 |

注意：`statelog350.zig:53-58,131-157` 虽有另一套已测 modifier 字段与生命周期 RVA，但它们不提供上表缺的对象链接/tick phase；`pins350.zig:227-247` 的通用 ModifierInstance 合同仍为空。两套代码的存在不能拼成一条未经验证的因果链。

## 4. 实际命令、exit 与证据哈希

| 编号 | 实际命令 | exit | 用途/结果 |
|---|---|---:|---|
| C1 | `python3 -B - <<'PY' ... PY`（附录 A） | 0 | PE/文件字节数/3.5.0 全文件 SHA；同时识别 live 已为 3.5.1 |
| C2 | `python3 -B - <<'PY' ... PY`（附录 B） | 0 | 64B 旧指纹在 3.4.4/3.4.5/3.5.0 同旧 RVA 全 false |
| C3 | `sha256sum kaysan-rederive/pins_bridge_344.json kaysan-rederive/resign.json _scratch/dispatch/disorder-direct-20261202/out/report.md _scratch/dispatch/disorder-direct-20261202/out/scripts/direct_probe.py _kaysan_build/patch/src/pins350.zig _kaysan_build/patch/src/damage_anomaly.c` | 0 | 固定证据版本，值见下表 |
| C4 | `node scripts/zc.mjs claim scripts/experiments/disorder/direct-hook-binary-evidence.md` | 0 | 认领唯一报告；车道 `adad28b9-302` |
| 非证据目录探测 | `pwd; ls -la; ls -la tools; ls -la src` | 2 | 根/tools 列出成功；根下无 `src`，未据此作技术结论 |
| 非证据目录探测 | `ls -ld /mnt/f/zzz_upgrade/*; ls -ld '/mnt/f/3.2/Combat Logs/.diagnostics/'*` | 0 | 只用于定位 baseline/既有诊断目录 |

DSH `read/grep/glob` 调用均为只读文件检查，不是 shell 命令；初次宽泛递归 glob 超时后未再依赖它，技术结论只来自上列实测与精确 file:line。

C3 原始输出：

```text
3f845be91e6ea23c01d8779ddffd2c135f3c025905d4d9aca2179283a97c63c1  kaysan-rederive/pins_bridge_344.json
c0fd3daf53612eb779a95c1035ae1a43f2da4e9d6ad074c0ff95a19d09a85709  kaysan-rederive/resign.json
aea709455bccb4a34f51325cae350b97f39552902f24fc95a32bfb4398ef7b7f  _scratch/dispatch/disorder-direct-20261202/out/report.md
72e2af9693f40cf171ae999700713f53e9dbedcf779d46b7caf38bdd2c60f325  _scratch/dispatch/disorder-direct-20261202/out/scripts/direct_probe.py
83b209df9c56b2ae749630c78e7b4ebf36eec33b141fd3a01f776ef93dbd262b  _kaysan_build/patch/src/pins350.zig
0530bcf2de3e30c50e10429e2d1bceef13a9dff29e46fa5cfca0071c6b8cb01c  _kaysan_build/patch/src/damage_anomaly.c
```

## 5. 交回判据

本轮没有证据支持填写任何 3.5.0 anomaly/predecessor/tick pin 或实现 runtime hook。重开至少需要一项**同版新证据**：① 从 baseline 字节与调用图闭合 be_hit→evt→ctx→result 的身份和参数方向；或② 闭合 overwrite 结算到 predecessor 实例/result_seq 的生产边；或③ 闭合 DoT tick 结算到 tick id/phase/clock 的生产边。三者不能互相替代，也不能由旧版字段值、UI 回调、modifier 生命周期或日志邻近关系补足。

## 附录 A：C1 实际 here-doc

```bash
python3 -B - <<'PY'
import os, struct, json, hashlib
paths = [
 '/mnt/f/zzz_upgrade/baseline-CNBetaWin3.5.0/GameAssembly.dll',
 '/mnt/f/3.2/GameAssembly.dll',
 '/mnt/f/zzz_upgrade/baseline-CNBetaWin3.4.5/GameAssembly.dll',
 '/mnt/f/zzz_upgrade/baseline-3.4.4/GameAssembly.dll',
]
for path in paths:
    row = {'path': path, 'exists': os.path.isfile(path)}
    if row['exists']:
        row['bytes'] = os.path.getsize(path)
        with open(path, 'rb') as f:
            dos = f.read(64)
            if len(dos) >= 64 and dos[:2] == b'MZ':
                peoff = struct.unpack_from('<I', dos, 0x3c)[0]
                f.seek(peoff)
                hdr = f.read(0x58)
                row['pe_signature'] = hdr[:4].hex()
                if hdr[:4] == b'PE\0\0' and len(hdr) >= 0x58:
                    row['TimeDateStamp'] = '0x%08X' % struct.unpack_from('<I', hdr, 8)[0]
                    row['SizeOfImage'] = '0x%08X' % struct.unpack_from('<I', hdr, 0x50)[0]
        if '3.5.0' in path:
            h = hashlib.sha256()
            with open(path, 'rb') as f:
                while True:
                    b = f.read(8 * 1024 * 1024)
                    if not b: break
                    h.update(b)
            row['sha256'] = h.hexdigest()
    print(json.dumps(row, sort_keys=True))
PY
```

## 附录 B：C2 实际 here-doc

```bash
python3 -B - <<'PY'
import struct,re,json,hashlib
root='/mnt/f/zzz_upgrade/_reverse_engineering'
text=open(root+'/_kaysan_build/patch/src/pins.h').read()
m=re.search(r'#define PIN_AnomalyGauge_be_hit_FINGERPRINT \{([^}]*)\}',text)
fp=bytes(int(x,16) for x in re.findall(r'0x([0-9a-fA-F]+)',m.group(1)))
print(json.dumps({'fingerprint_len':len(fp),'fingerprint_sha256':hashlib.sha256(fp).hexdigest(),'fingerprint_hex':fp.hex()}))
for label,path in [
 ('344','/mnt/f/zzz_upgrade/baseline-3.4.4/GameAssembly.dll'),
 ('345','/mnt/f/zzz_upgrade/baseline-CNBetaWin3.4.5/GameAssembly.dll'),
 ('350','/mnt/f/zzz_upgrade/baseline-CNBetaWin3.5.0/GameAssembly.dll')]:
 with open(path,'rb') as f:
  d=f.read(64); pe=struct.unpack_from('<I',d,0x3c)[0]; f.seek(pe+6)
  nsec=struct.unpack('<H',f.read(2))[0]
  f.seek(pe+20); optsz=struct.unpack('<H',f.read(2))[0]
  opt=pe+24; f.seek(opt+56); sizeimg=struct.unpack('<I',f.read(4))[0]
  f.seek(opt+optsz); secs=[]
  for i in range(nsec):
   s=f.read(40); name=s[:8].rstrip(b'\0').decode('ascii','replace'); vsz,va,rsz,rp=struct.unpack_from('<IIII',s,8); secs.append((va,vsz,rsz,rp,name))
  rva=0x1a5fdb20; hit=None
  for va,vsz,rsz,rp,name in secs:
   if va<=rva<va+max(vsz,rsz) and rva-va<rsz:
    f.seek(rp+rva-va); b=f.read(64); hit={'section':name,'file_offset':hex(rp+rva-va),'bytes_hex':b.hex(),'matches_342_fingerprint':b==fp}; break
  print(json.dumps({'label':label,'path':path,'SizeOfImage':hex(sizeimg),'rva':hex(rva),'read':hit}))
PY
```

附录 B 仅删去了原命令中一行永不执行的 dead-code `optsz ... if False else None`，其余 PE 映射、输入、指纹和输出逻辑一致；未借整理附录重跑或改变结果。
