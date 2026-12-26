# P04 — Inject 回调、取消与控制流

**需求**：R1、R2、R3；**依赖**：P03。 [注入器](../design/injectors.md) 所有 `Inject` 节点和控制流为实施约束；沿用 [织入](../design/weaving.md) 的共享索引和合并模型。

- 实现 `HEAD`、显式 `RETURN`、自然 `TAIL`、独立调用前的 `INVOKE`。按函数边界定位，保留 directives、返回表达式求值和原 try/finally；构造器只在已定义的安全形态插入观察逻辑。
- 实现 `InjectionContext` 和一次处理函数的控制状态，不调用运行时 registry。按优先级合并同点回调；明确不可取消时误用、过期调用、`cancel()` 和 `setReturnValue` 的结果。async 目标在合法点顺序 await async 处理函数，不改同步路径、Promise 传播和 finally 控制权。
- 给实例、静态和顶层函数提供同一注入器语义；构造器、生成器及不适用组合按契约提前失败。与 P05 的调用前观察共用锚点，不能先后两次另行改写 `return` 或原调用。

**验收**：运行受控输出，短路后原目标副作用不存在；普通回调返回不起控制作用，`RETURN` 返回表达式只算一次；异步顺序、拒绝、原 `finally`、构造器 `super` 和禁止形态匹配 [A05](../acceptance.md#a05-回调注入与时序)。**保留测试**：一条公开 seam 的成功 fixture，从 `loadMixins` → Oxc → 消费产物，验证 `HEAD` 注入造成可观察结果。其它边界用临时验证。
