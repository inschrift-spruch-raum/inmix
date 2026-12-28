# 架构、事实与关键取舍

## 已核验现状

- 规划基线是 `main` 的 `4172a5664eb0a104946e2c7a3aee70cf61a71c1f`： [源码入口](../../../../src/index.ts) 与 [测试](../../../../tests/index.test.ts) 是 greeting 占位；[包清单](../../../../package.json) 未声明 Oxc 依赖，当前是私有 ESM 模板。 [tsdown 配置](../../../../tsdown.config.ts) 从 `src/index.ts` 构建到 `lib/`，生成类型；[CI](../../../../.github/workflows/ci.yml) / [release](../../../../.github/workflows/release.yml) 已使用 Node 24 和 pnpm。仓库无此能力的现存行为需要迁移。
- 只读对照了分支 `docs/mixin-js-planning-baseline` 的 `65ad67d2adb659f514ddc3f4dcf3db95e92036e3` 的 scope、能力矩阵、术语和 ADR。共同祖先为 `9cd0cf214b625b3dba1171bae6fa31543ca2533e`。详见 [调研](../../../research/mixin-js-planning-baseline.md)。
- SpongePowered Mixin 通过 [MixinConfig](https://github.com/SpongePowered/Mixin/blob/4053421aa10aaac6127d969028a29c94fe3054f6/src/main/java/org/spongepowered/asm/mixin/transformer/MixinConfig.java) 选择类，使用 ASM 处理字节码；[`@Inject`](https://github.com/SpongePowered/Mixin/blob/4053421aa10aaac6127d969028a29c94fe3054f6/src/main/java/org/spongepowered/asm/mixin/injection/Inject.java) 定位方法和指令，`CallbackInfo` 控制取消。这里只借鉴模型和用法。
- 当前计划基线是 [npm `oxc-transformer@0.2.5`](https://registry.npmjs.org/oxc-transformer/0.2.5)，是独立 WASM wrapper，不是 Oxc 官方 `oxc-transform`。该版本的 [公开导出](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/23c8b58bab3c5355780f591d92917bd41ba61e2a/src/ts/index.ts) 和 [API 文档](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/23c8b58bab3c5355780f591d92917bd41ba61e2a/docs/api.zh.md) 已移除独立的 `parse` / `parseSync`、`analyze` / `analyzeSync`、`generate`，没有兼容子路径。加载和目标变换都只依赖公开的 Oxc `transform`、有序插件和原生 codegen。
- [变换实现](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/23c8b58bab3c5355780f591d92917bd41ba61e2a/src/ts/transform.ts) 和 [插件调度](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/23c8b58bab3c5355780f591d92917bd41ba61e2a/src/ts/plugins/dispatch.ts) 仍在独立 JS 回调中提供当前 `program` 与 `semantic`；要看编辑后绑定，放下一个 JS 回调，不复用旧快照或符号 ID。没有跨文件绑定修复。返回 `diagnostics` 仍会生成代码；抛错会被包装为带 `cause` 的拒绝。上述是源码和元数据核验，不是本项目联调结果。

## 模块责任与依赖方向

| 模块 | 计划位置 | 唯一责任与接缝 |
| --- | --- | --- |
| 公开接口 | `src/index.ts`、`src/config.ts` | 只发布一个根入口；从 `config.ts` 导出类型合同，其余模块按能力拆分，根入口重导出。 |
| 声明与加载 | `src/declarations.ts`、`src/load.ts` | 校验静态声明、准备去类型的处理函数、绑定只读规则数据并形成加载集合；调用方提供读取 adapter。 |
| Oxc 插件 adapter | `src/plugin.ts` | 把两种工厂入参归一成一个加载集合；从 `run(input)` 取得 Program、文件名、语义快照；委托织入并转换失败。 |
| 织入 | `src/weave/` | 先取目标与编辑计划，再在独立 Program 上应用；封装词法绑定、导入、冲突、生成节点和诊断。各规则通过同一内部编辑模型参加，不直接控制外层管线。 |
| 规则 | `src/weave/` 内按回调、表达式、成员划分 | 编译选中的规则；配置归一化、编辑计划和外层原子性在织入模块负责。实现者可合并浅层模块，不新增公开入口。 |

数据流：调用方清单 → [Oxc `transform` 声明加载链](loading.md#声明加载流水线) → 加载集合 → 宿主的 Oxc `transform` → Mixin 插件规划与提交 AST → 后续 Oxc passes → 原生结果。读取只发生在创建目标插件前；本库不读取或执行目标源码。产物不依赖 `mixin-js`，显式 ESM 依赖按宿主规则加载，[全局值与函数](globals.md) 在目标运行端按 JS 规则查找，无构建期求值或运行时 Mixin 注册表。

## 与参考基线不同的决定

| 参考方案 | 新计划及理由 |
| --- | --- |
| `registerMixins(URL[])` 产出 URL 数组，并列自建 `transform()` | 清单内可放内存源码或 URL，显式 `loadMixins` 产出不透明集合；插件工厂也可从清单加载。只走 Oxc 的 `transform`，避免并行入口契约和不透明的全局注册。 |
| `@Mixin('Player')` + 宽目标选择器和任意谓词 | 必须声明模块身份和类或函数名；结构化语法避免跨文件同名及运行任意谓词。JS/TS 函数和成员按源码位置而非 JVM 签名定位。 |
| `ArgsView` / `ReturnSignal`，将处理函数一律合为目标类成员/同作用域声明 | 按 R7 采纳分支 ADR 0008、0010 的 [直接返回信号](injectors.md#inject-的控制流)，不迁入 `ArgsView` 或其他分支接口。保留非泛型、只读的注入上下文；处理函数仍编译为目标函数内的词法调用片段，只有明确的成员规则才生成成员。 |
| `Inject` 是唯一确认注入器，其余大多候选；3200 行预算 | 本计划给与需求相关的 JS 规则各设交付任务和可验收适用域；不从参考分支继承候选机制、行数上限或 API 名。继续遵守当前仓库的工具链和测试预算。 |

## 实施验证门槛

1. **Oxc 0.2.5 工件和类型**：P01 用 registry tarball 跑一次声明加载链、一次目标变换链。核实在同一声明 `transform` 内摘取原始 DSL、擦除 Mixin 类型、用下一插件取得新作用域和保留的导入，随后把 TS Mixin 合入 JS 目标。实测合成 AST、真实私有名、UTF-16 坐标、`cause`、source map 和 TS pass 后的语言模式；不从文档推论为已通过。
2. **跨源码绑定与执行时序**：P03–P06 做最小正反 fixture。优先使用公布的插件顺序、语义快照和 AST 表达处理迁移问题，不使用私有 WASI 接口、正则脱类型或伪造 source map。Oxc 的语义快照不等于局部变量的确定初始化分析；P03 在实际锚点用控制流证据校验，并验证全局未被目标同名绑定捕获。作用域、初始化或求值顺序不能证明时按契约诊断。
3. **环境与发布**：在受控浏览器证明真实 WASM worker、启用跨源隔离及正确资源响应；在当前仓库支持的 Node 线验证打包消费者。宿主能力、依赖版本或上游桥不满足时，留下最小复现和影响，检查是否能通过公开 API 的 AST 表达调整解决。仍不通则保持对应验收未通过，不能用模拟浏览器、另一个引擎或放宽语义冒充。
