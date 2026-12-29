# inmix 规划基线调研

> **目标 ref：** `refs/heads/docs/mixin-js-planning-baseline`
> **目标 commit：** `65ad67d2adb659f514ddc3f4dcf3db95e92036e3`（2026-10-06）
> **核验日期：** 2026-12-26（Asia/Shanghai）
> **口径：** checkout 留在 `main`，目标 ref 通过 `git show` / `git ls-tree` 只读读取。
> **历史命名：** 保留固定提交里的 Git ref 和拟议 API 名称以便核对；它们不是当前 `inmix` 的公开接口。

## 执行摘要

该方案是一个**编译期 JavaScript/TypeScript 源码织入库**：Inmix 源码用 Stage 3 decorator 语法声明规则，`registerMixins(URL[])` 静态读取并登记源码；调用方再选 `oxc-transformer` 插件或库自己的 `transform()`，把注入函数、调用和绑定写入目标 AST，直接返回底层 transformer 产物。基线确认 `Mixin`、`Inject`；其他列出的能力多为候选或待评估。它排除运行时对象修补、loader、executor、runtime hooks 和产物后处理。来源：目标 ref 的 `docs/goal-scope.md`、`docs/goal-prompt.md`、`docs/decorator-capability-matrix.md` 与 ADR 0001–0010。

这是一份规划，不是已实现的库。目标 ref 的 `src/index.ts`、`tests/index.test.ts` 仍是 greeting 模板；README 明确写明没有当时拟议的运行时 API。目标 ref 的 `package.json` 与 `pnpm-lock.yaml` 没有 `oxc-transformer` 依赖。本次没有运行测试，也没有改源码、配置、既有文档或 Git refs。

最关键的核验结果：

- Stage 3 decorators 定义的是类与类元素定义过程中的 decorator 调用/受限替换语义。方案注册器只 parse、不执行源码，因此 decorator 写法实际承载项目自定义的静态 DSL；需明确参数的静态语法、谁执行定义模块及副作用是否允许。规范不提供 AST 注册或织入功能。
- 分支引用的 `oxc-transformer` 是 `inschrift-spruch-raum/oxc-transformer` 自有 WASM wrapper，不是 Oxc 官方 `oxc-transform` NAPI 包。固定源码有 JS AST visitor/plugin、`transform()`、打印与可选 lowering，但不自动做名称卫生改写或 binding repair，semantic 是原输入快照。自定义编辑与 native lowering 同开 source map 会抛错；comments 不由 printer 输出；Inmix 源到 target 的映射未证。
- 最高风险是跨 Inmix / target 的词法绑定、imports、private names、`this` / `super` 和控制流语义，以及两种入口是否等价。`registerMixins()` 拟议返回值只有 URL 列表，尚未说明插件和 `transform()` 如何拿到同一个不可变注册快照。

`main` 与目标 ref 是从 merge-base `9cd0cf214b625b3dba1171e6fa31543ca2533e` 分叉的 sibling refs，不是目标分支领先 main。main HEAD 为 `6182cd2e6c1765d9c4808a04bc9f20cc52b32ecc`；main 侧后续增加了 `docs/research/java-mixin.md`，但源码、测试、package 仍是模板。以下结论只描述目标 SHA 的规划基线，不把 main 的后续研究写成实现。

## 提案轮廓

```text
Inmix 声明（Stage 3 decorator 语法）
    ↓
registerMixins(sources: readonly URL[])
    ↓
oxc-transformer 插件  或  该历史方案的自建 transform()
    ↓
原生 oxc-transformer 产物
```

注册按 URL 读取 Inmix 源码并解析 AST，不执行 Inmix 或 target 模块。注册不是 loader。产物由调用方保存、加载和执行；宿主范围是 Node.js 与 Web。浏览器还依赖 WASM、线程和 cross-origin isolation。来源：ADR 0001、0002、0003、0005、0009 与 `docs/goal-scope.md`。

已确认契约意图：

- `@Mixin("Player")` 关联目标；`@Inject("tick", { at: "HEAD" })` 选择方法和位置。
- 类目标获得注入成员；独立函数目标在原词法作用域获得注入函数。注入代码、调用和绑定都在变换期写入 AST。
- `ArgsView<TArgs>` 是只读参数视图，意图支持位置索引及稳定参数名。`Return()` / `Return(value)` 仅供 `Inject` 直接返回；普通返回值不停止目标函数，跨闭包/回调边界应在变换期失败。
- 目标成员以变换期绑定解析；闭包值、声明侧自由变量、`super` 和词法 `this` 不自动迁移。目标私有成员不能靠字符串/索引/运行时反射替代。
- 必需目标未命中、匹配数量不符、冲突或规则不适用时严格失败；成功交付前必须验证所有必需规则。
- 确认范围为 `Mixin` / `Inject`。`Shadow`、`Overwrite`、`Unique`、`Accessor`、`Invoker`、`Redirect`、`ModifyArg(s)`、`ModifyConstant` 是候选；`ModifyVariable` 待评估；新增成员不在默认完成项中。

以上是计划中的约束，并非实现或测试证明。来源：`docs/goal-scope.md`、`docs/decorator-capability-matrix.md`、ADR 0004、0006、0008、0009、0010。生产源码预算为 `src/**/*.ts` 不超过 3,200 个非空行，含注释（ADR 0007）。

## 逐主张来源与判断

| 主张 | 一手来源 | 判断 |
| --- | --- | --- |
| Stage 3 decorators 支持静态注册/AST weaving | [TC39 proposal（固定 commit）](https://github.com/tc39/proposal-decorators/blob/a81149ffa1253601329b64542123ac52f839d139/README.md)；[TypeScript 5.0 decorators](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-0.html#decorators) | 标准说 decorator 在类/元素定义时作为函数调用，并可返回同语义替换值；TS 新模式不同于 legacy，不兼容 `emitDecoratorMetadata` 且不支持参数 decorator。**没有静态注册语义。** 本案只 parse，所以需限定静态参数、非字面表达式的处理、执行定义模块的责任及副作用规则。 |
| 本提案等同 TypeScript mixins | [TypeScript Handbook: Mixins](https://www.typescriptlang.org/docs/handbook/mixins.html) | Handbook 讲 class-expression factory 接收基类并返回继承类；本提案是对既有 target 源码做 AST 织入。概念可类比，机制不等同。 |
| `oxc-transformer` 有所需的公开扩展点 | wrapper 固定 SHA [`transform.ts`](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/4ca2d9f0fb88e98232a6517f97087ecfc90dc8bf/src/ts/transform.ts)、[固定 README](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/4ca2d9f0fb88e98232a6517f97087ecfc90dc8bf/README.md)、后续 [v0.2.0 README](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/v0.2.0/README.md)；对照 Oxc 官方 [`oxc-transform` NAPI README](https://github.com/oxc-project/oxc/blob/0319388624c29fbeb2773497f8ec1ac73d8624b5/napi/transform/README.md) | 固定 wrapper 有可变 ESTree、ordered JS plugins/run hooks、visitor、打印和可选 lowering；0.2.0 已改进为 native codegen、带 comments 的生成和有序 JS/WASM/Oxc pass。官方 Oxc NAPI 仍是另一包/API。本案 package/lock 未声明 wrapper 依赖；不能把 0.2.0 改进倒填为基线证据，也不能假设它替方案解析 URL。 |
| Oxc 会维护 Inmix 与 target 的词法绑定 | wrapper [0.1 固定 README 语义限制](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/4ca2d9f0fb88e98232a6517f97087ecfc90dc8bf/README.md#L184-L189)；后续 [v0.2.0 README](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/v0.2.0/README.md) | 固定版本及 0.2.0 都不承诺自动 hygienic renaming 或 binding repair。0.2.0 可为每次 JS/WASM callback 准备当前 Program 的语义快照，但快照只读，编辑后不会 live 更新；Inmix 与 target 间的名称、imports、shadowing、`this` / `super` 与 private-name 绑定仍需本项目负责。 |
| Inmix→target source map 可随原生产物交付 | wrapper 固定 [`transform.ts`](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/4ca2d9f0fb88e98232a6517f97087ecfc90dc8bf/src/ts/transform.ts)、[0.1 README map/输出限制](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/4ca2d9f0fb88e98232a6517f97087ecfc90dc8bf/README.md#L219-L223)；后续 [v0.2.0 README](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/v0.2.0/README.md) | 0.1 固定基线中 `lower` + custom `codegen.sourcemap` 直接 `TypeError`，且 printer 丢 comments。0.2 改用 native codegen 并支持 comments，但 map 仍只描述原始单一 source 的 retained spans；synthetic zero-span 无有意义原位，edited spans 不重算。**多个源码到 target 的 map 仍未示证**，是高优先风险。 |
| `URL[]` 在 Node/Web 用同一路径读取 | [WHATWG URL](https://url.spec.whatwg.org/#api)、[Node `URL`](https://nodejs.org/api/url.html#class-url)、[Node `fs` file URL](https://nodejs.org/api/fs.html#fspromisesreadfilepath-options)、[Fetch CORS](https://fetch.spec.whatwg.org/#http-cors-protocol)、[Node fetch](https://nodejs.org/api/globals.html#fetch) | `URL` 是 WHATWG Web API；Node `fs` 接受本地 `file:` URL，浏览器使用 Fetch。跨源 Fetch 受 CORS；Oxc WASM 的 COOP/COEP/SharedArrayBuffer 是另一条件。需分别验证 scheme、CORS、credentials、redirect、大小、错误与 URL 基址。 |
| Sponge Mixin 可直接提供 JS 语义 | [Sponge Mixin 固定 README](https://github.com/SpongePowered/Mixin/blob/4053421aa10aaac6127d969028a29c94fe3054f6/README.MD#L6-L11)、[ASM `ClassNode` Javadoc](https://asm.ow2.io/javadoc/org/objectweb/asm/tree/ClassNode.html) | Sponge Mixin 通过 ASM 与 runtime classloading 服务转换 Java class；ASM `ClassNode` 是字节码树。该项目明示不承诺 Java API/JVM 机制兼容，故需为 JS AST 重新定义目标选择、绑定、冲突和错误语义。 |
| Return/async/严格失败协议已完整 | ADR 0006、0008、0010 | 这是分支设计，不是运行事实。生成器协议未定义；普通 async handler 的 await 顺序、异常/rejection、多个 handler 传播、`finally` 和目标 Promise 行为也未闭合。 |

### 版本时间线

目标 ref 是 2026-10-06；其引用的 wrapper 源码 SHA README 记载 Oxc 0.152.0 基线，对应 npm 0.1.0 发布线（[0.1.0 元数据](https://registry.npmjs.org/oxc-transformer/0.1.0)，2026-10-02）。截至本报告日期 registry latest 是 0.2.0（[packument](https://registry.npmjs.org/oxc-transformer)，2026-12-25）；主代理另核对了第一方 [v0.2.0 README](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/v0.2.0/README.md)。**不要把这两条状态合并：** 基线判断只按其固定 SHA / 0.1.0 时代证据；0.2.0 是后续上游变化，且 当时的方案仍未声明依赖。

0.2.0 相对固定基线改用 native Oxc codegen、让 comments 进入 codegen，并将 JS、caller-resolved WASM 与官方 Oxc passes 放进有序管线；这是后续能力演进，不会自动补齐该历史方案的设计。0.2 README 仍明确 semantic 是只读快照、不会自动做 hygienic renaming / binding repair；包本身不解析 URL、path 或 registry，resolver 由 caller 提供；source map 只描述原始单一 source 的 retained spans，synthetic zero-span 节点无原位、edited spans 不重算；浏览器仍要求 cross-origin isolation。影响是本方案的 URL 注册器必须自建读取/解析逻辑（并处理浏览器 CORS），跨 Inmix 与 target 的双源 source map 仍不可假定存在；这些属于需实现或验证的边界，不足以断言整个方案不可行。

## 关键风险与最小实验

1. **依赖身份和注册接缝（P0）。** 固定准确 wrapper 版本与 lock integrity；确认“plugin”具体指 wrapper 的 `TransformPlugin` 还是另一层适配器。0.2.0 不提供 URL/path/registry resolution，resolver 明确由 caller 负责；所以项目要自建 URL 读取/解析（浏览器同时满足 Fetch CORS）。写清插件与自建 `transform()` 如何取得同一注册快照。拟议 `registerMixins(): Promise<readonly URL[]>` 不携带 AST；快照生命周期、并发隔离、重复注册和错误处理未定义。
2. **最小垂直切片：一份 Inmix URL + 一个 TS 类方法 target。** parse Inmix、把 handler 合入 class 并调用；逐项覆盖 static/instance、同名局部变量、显式 import alias/相对路径、`this`、private name、构造器 `super()`。再加独立函数 target。两条入口用同一快照，比较代码、诊断和可观察结果。此实验验证 AST 合并，不代表整个范围可行。
3. **定清 Stage 3 DSL。** 给 `@Mixin` / `@Inject` 静态参数一组允许与拒绝样例；确认函数调用/变量参数是否拒绝、实际执行定义模块时由谁提供 decorator 函数、是否有副作用。区分 parse 成功与宿主可执行。
4. **核对产物契约。** 目标带注释与 source map；Inmix 来自独立文件；检查 comments、合成节点、source provenance、lowering。0.2 的 native codegen 已覆盖 comments，但 source map 仍是原始 source / retained-span 模型；明确是否支持 Inmix+target 双源 map。若需要多个 source，先证明不违反“产出后无后处理”。
5. **定义 async/ReturnSignal。** 用 sync、async return signal、普通 async handler、handler rejection、多个 handler、`try/finally`、嵌套 callback、generator fixture 固定 await、排序、异常及目标 Promise 语义。
6. **真实 Node/Web 读取。** Node 使用 `file:` URL；浏览器验证同源及跨源 CORS；单独按 wrapper 要求启用 COOP/COEP 与 WASM threads。不能用浏览器 DOM shim 代替实际运行证据。

## 可执行结论

当前证据支持“可用 JS AST visitor 做原型”，不足以支持“已证明能按契约交付完整 Inmix 语义”。在扩展 decorator 矩阵前，先冻结依赖/API 与 decorator DSL；随后用上面垂直切片解决 AST 绑定、static/instance、注册快照和两入口等价；接着验证 source map、async/control-flow 与真实 Node/Web。每一项标注为底层已保证、本项目需实现或暂不支持。候选能力只有达到矩阵晋级条件后才进入验收。

本次交付仅此新报告 `docs/research/inmix-planning-baseline.md`。目标路径在写入前不存在；未切换 checkout、未运行测试、未改其他文件或 Git refs。

## 实际读取范围与来源索引

目标 SHA 实际读取：`docs/goal-scope.md`、`docs/goal-prompt.md`、`docs/decorator-capability-matrix.md`、`CONTEXT.md`、`README.md`、`README.zh.md`、`docs/adr/0001-transform-before-execution.md` 至 `docs/adr/0010-return-signal-control-flow.md`、`src/index.ts`、`src/README.md`、`tests/index.test.ts`、`tests/README.md`、`package.json`、`pnpm-lock.yaml`（查 Oxc 依赖）和 `AGENTS.md`。另以 `git ls-tree` 核对目标树。

main 对照实际读取 `README.zh.md`、`src/index.ts`、`tests/index.test.ts`、`package.json`、`docs/research/java-mixin.md`；基线与 main 的 merge-base 为 `9cd0cf214b625b3dba1171e6fa31543ca2533e`。main 当前源码/测试/package 仍为模板。

一手来源：

- [TC39 decorators proposal](https://github.com/tc39/proposal-decorators/blob/a81149ffa1253601329b64542123ac52f839d139/README.md)、[TypeScript decorators](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-0.html#decorators)、[TypeScript mixins](https://www.typescriptlang.org/docs/handbook/mixins.html)。
- [WHATWG URL](https://url.spec.whatwg.org/#api)、[Fetch CORS](https://fetch.spec.whatwg.org/#http-cors-protocol)、[Node fs](https://nodejs.org/api/fs.html#fspromisesreadfilepath-options)、[Node URL](https://nodejs.org/api/url.html#class-url)、[Node fetch](https://nodejs.org/api/globals.html#fetch)。
- [wrapper fixed README](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/4ca2d9f0fb88e98232a6517f97087ecfc90dc8bf/README.md)、[`transform.ts`](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/4ca2d9f0fb88e98232a6517f97087ecfc90dc8bf/src/ts/transform.ts)、[v0.2.0 README](https://github.com/inschrift-spruch-raum/oxc-transformer/blob/v0.2.0/README.md)、[npm 0.1.0 元数据](https://registry.npmjs.org/oxc-transformer/0.1.0)、[registry packument](https://registry.npmjs.org/oxc-transformer)。
- [Oxc official NAPI README](https://github.com/oxc-project/oxc/blob/0319388624c29fbeb2773497f8ec1ac73d8624b5/napi/transform/README.md)、[Sponge Mixin README](https://github.com/SpongePowered/Mixin/blob/4053421aa10aaac6127d969028a29c94fe3054f6/README.MD#L6-L11)、[ASM ClassNode Javadoc](https://asm.ow2.io/javadoc/org/objectweb/asm/tree/ClassNode.html)。
