# 内部架构与源码归属

## 分层与方向

保留四个能独立理解的职责：**Oxc 宿主适配**、**声明准备**、**目标与选择**、**织入计划与应用**。内部文件只为集中真实知识而拆：例如让所有注入器共用切片与计数，让绑定迁移统一处理别名与自由引用。只为支持单一实现而新建可插拔注册器、抽象 Oxc 接口或“一装饰器一文件”，都会扩大接口并分散规则，不采用。

```text
src/index.ts（唯一发布入口，只显式导出）
  ├─ markers.ts / diagnostics.ts
  └─ plugin.ts（唯一加载集合生产、查表与 Oxc 适配）
       ├─ declarations/collect.ts → 规则解码、处理函数扫描 → declarations/model.ts
       └─ weave/index.ts（编排与提交）
            ├─ weave/rules.ts → 选择 → 候选枚举 → 原目标索引
            │                └─ 回调 / 表达式 / 成员编辑 → 绑定迁移与名字分配
            └─ edit-plan.ts（统一应用；不调选择器或 handler 生成器）
织入侧只消费 declarations/model.ts，不反向调用声明提取或 Oxc 工厂。
ast/ 为声明和织入的共同低层；原始 Oxc 类型来自指定 peer。
```

箭头表示调用方向，不表示每个文件都经过目录入口转发。同目录使用直接相对导入；跨目录使用包清单既有的 `#src/*` 别名，遵循原规则对父目录相对导入的限制。类型用 `import type` 引入；不开通配桶。`weave/index.ts` 是实际调度器，不是公共导出表。静态源码图（含跨模块类型依赖）应无环，禁止内部回导 `src/index.ts`，也不以动态导入掩盖循环。

## 源码迁移归属

行号是拆分前 `7f4143a` 的原始位置，可用 `git show 7f4143a:src/index.ts` 查阅；下列路径都以仓库根为基准，对应[现有源码布局](../../../../src/README.md)。函数是定位锚点，相关类型、闭包和常量随实际职责迁移。

| 目标文件 | 现有锚点与所有权 | 包 |
| --- | --- | --- |
| `src/index.ts` | 5347–5400；只重导现有公开清单，显式区分值与类型。 | P06 |
| `src/markers.ts` | 98–280；公开 DSL 类型、`At`、`Return`、装饰器及同一 `compileTimeOnly`；统一标记包名常量但不公开该常量。 | P02 |
| `src/diagnostics.ts` | 282–357、1638 附近；唯一 `MixinError` 类和 `fail`、`checked`、位置投影，另提供仅有 `bad` 的声明诊断接口。 | P02 |
| `src/ast/syntax.ts` | 50–72、409–467 等；共享 AST 谓词、字面量、directive 计数和 `spanKey`，保留 ESTree `null` 语义。 | P02 |
| `src/ast/traversal.ts` | 359–408、468–488、1776–1790、1828–1860；`Site`、原节点路径遍历和替换、引用位置及词法 receiver。 | P02 |
| `src/ast/semantics.ts` | 590–703、1905 附近；`makeBindingsSnapshot`、`isDirectEval`；用原 AST 的语义识别真实值绑定和具名标记。 | P02 |
| `src/ast/factory.ts` | 2847–3004，以及 `newMethod`/`handlerLiteral`/`arrayCopy`；生成 AST 和合成位置，不决定注入策略。 | P02 |
| `src/declarations/model.ts` | 705–808、1759–1775 和共享命名约束；规则、选择器、已准备处理函数及声明数据。不执行 Oxc，不认识 loader。 | P03 |
| `src/declarations/values.ts`、`points.ts` | 809–1097 的字面量、标记及方法选择器解码在 `values`；1098–1299 的 `At`、`Slice`、`makeDeclarationReader` 在 `points`，单向使用 `values`。 | P03 |
| `src/declarations/rules.ts`、`members.ts` | `rules` 管 1301–1426、1529–1636 的装饰器辨认、依附、注入器规则与分发；`members` 管 1436–1528 的有效方法和成员声明形态。 | P03 |
| `src/declarations/handler-syntax.ts`、`handlers.ts` | 1791–2135 的不同责任：前者验证直接返回信号、写位置及不支持语法，后者遍历并收集导入、成员、全局与信号引用，拥有默认全局允许名单。 | P03 |
| `src/declarations/collect.ts` | 1652–1757、2143–2270；`collectModule` 验证并去掉 DSL，`captureModule` 用下一阶段新语义收集可迁移 body；不调 `transform`、不读 URL。 | P03 |
| `src/weave/target-index.ts` | 2487–2736、2777–2814；原 Program 的词法位置、作用域、绑定查找、`Position` 和目标诊断位置。 | P04 |
| `src/weave/targets.ts` | 3017–3158、3979–4107；原类/函数/方法集合、`TargetClass`/`TargetFunction` 及锚点类型、每次变换共用的目标缓存。 | P04 |
| `src/weave/candidates.ts`、`select.ts` | 前者 3159–3371 从目标原节点枚举；后者 3372–3583 统一处理锚点、切片、ordinal、计数、重复选点与位置诊断。 | P04 |
| `src/weave/imports.ts`、`binding.ts` | `imports` 3584–3757 管唯一名称、重基和导入去重；`binding` 3758–3904、4572–4653 管原成员绑定、全局遮蔽和克隆 handler 的准确引用迁移。 | P05 |
| `src/weave/edit-plan.ts` | 3906–3978、4526–4570、4915–4940；表达式重叠判定和一次性应用顺序。自身不选点或生成回调协议。 | P05 |
| `src/weave/callback-sites.ts`、`callbacks.ts` | 前者 4108–4333 及 `initialized`/`capturedLocals`，负责合法执行位置、信号兼容、捕获初始状态；后者 4338–4525 的身份信号、上下文、同步/异步回调和记录。通用 AST 构造归 `ast/factory`。 | P05 |
| `src/weave/expressions.ts` | 4942–5179；五种表达式改写的求值形状，共用调用包装逻辑及编辑计划。 | P05 |
| `src/weave/member-edits.ts` | 4682–4913；生成桥接/私有辅助方法、检查冲突、安排覆盖 body；复用原字段绑定。 | P05 |
| `src/weave/rules.ts` | 5180–5251；按已加载顺序规划单条声明中的成员与注入规则。 | P05 |
| `src/weave/index.ts` | 5252–5306；输入克隆、原目标索引、名称保留、错误汇总，无错误才提交。对上只提供 `weave`。 | P05 |
| `src/plugin.ts` | 75–97、2272–2485、5307–5345；两种工厂、清单 I/O、两个 Oxc pass 的装配、唯一 brand/WeakMap、输入文件精确分发。 | P06 |

### 已识别的去环点

- `makeDeclarationReader` 要使用 `readPoint`/`readSlice`：它与点解码同属 `points`。`values` 不认识 `points`；AST 字面量读取接受 `Expression | undefined`，不依赖 DSL 别名。通用 `isTypeDeclaration` 留在 AST 层；选择不导入 `collect`。
- `targets` 中的查找只依赖自身定义的目录状态（原索引、每次变换的类/函数缓存）。`edit-plan` 持有或组合这份状态，绝不让 `targets` 反向导入 `ModulePlan`。`Anchor` 放在 `targets`，由 `candidates` 产出；`callback-sites` 为返回临时名只接收分配器，不需要整个编辑计划。
- `arrayCopy` 和 `handlerLiteral` 作为已有生成细节置于 AST 工厂，被应用和回调生成共同使用；避免 `edit-plan → callbacks → edit-plan`。`prepared` 数据类型在声明模型而非扫描模块，避免织入向加载层回调。

- 扫描处理函数和解码规则共享声明错误报告逻辑；扫描只获得 `bad`，不实例化规则读取器。拆开节点路径遍历与语法值提取，再将单条声明的规则调度与整模块提交分开，以集中职责并遵守既有的依赖数上限。

规划时按现有顶层符号和上述改造做了只读依赖映射：候选归属无遗漏，静态图无环。候选文件覆盖的原行段最大约 298 行（不含新导入、导出及格式调整），不是未来 lint 的保证；实施时以格式化后的真实 lint 为准。若有超限，优先沿同一职责分出子阶段，例如回调位置与捕获验证，不压缩格式或改规则。
