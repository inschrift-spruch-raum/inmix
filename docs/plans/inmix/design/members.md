# 成员规则

这些是 Sponge Mixin 常见成员能力的 JS 源码对应物，不是注入点选择器。仅适用于类目标；不动原目标的 `extends`、原型链和静态初始化顺序。与注入器一起走 [同一编辑计划](weaving.md)，目标成员只看当前源码中已声明的成员。

| 装饰器 | 声明形态 | 结果 |
| --- | --- | --- |
| `@Shadow({ target, kind })` | 字段占位（无 initializer，可用 TS `!`），或空方法占位；`target` 是精确公开或 `#private` 名。`kind: 'field'` 绑定显式字段；`'method'` 绑定方法。占位静态性与原成员一致。 | 不复制占位。把处理函数对占位 `this.alias` 的引用编译成真实 `this.target` / `this.#target`；保留原接收者和 JS 读写/调用语义。 |
| `@Unique()` | 具名普通方法，可静态或实例，不是字段、访问器或构造器。 | 新增同静态性的私有方法，用确定性无冲突的 `#` 名；同一 Inmix 中引用该声明的 `this.alias` 重绑定过去。其它 Inmix 或目标选择器不能使用生成名。 |
| `@Overwrite({ method })` | 有 body 的同静态性、同 async 标记的普通方法；只支持目标和声明具有相同顺序与名称的简单参数（可带可擦除 TS 类型、无默认值/解构/rest）。 | 替换目标 body 而不替换其名称、参数、修饰符或装饰器。保留原 directive prologue；不能覆盖构造器、getter/setter、生成器或运行时才添加的成员。 |
| `@Accessor({ field, mode })` | `mode: 'get' | 'set'` 的公开空方法声明，方法名就是新公开名；get 无参数，set 一个具名参数，目标为同静态性显式字段。 | 生成读方法或写方法。读返回对应字段值；写进行一次赋值并返回 `undefined`。允许 `#private`，不能把 TS `readonly` 字段作为写目标。 |
| `@Invoker({ method })` | 同静态性公开空方法，具名 rest 参数；`method` 是匹配规则中的成员选择器，选普通方法。 | 按原 receiver 转发实参与返回值，不额外 await；不支持构造器、getter/setter 或生成器。 |

- 注入处理函数可用 `this` 作为实际目标值。若进行 `this.member` 访问，`member` 必须在所属 Inmix 里声明为 `Shadow` 或 `Unique`；不把 Inmix 类未迁移的成员误绑定到目标上的同名。计算访问（`this[key]`）、未声明私有名或歧义绑定必须诊断。嵌套箭头的词法 `this` 同规则，普通嵌套函数的动态 `this` 不重绑。类 `#private` 读写/调用用真正的私有 AST 节点，不靠字符串键或反射；子类/借用 receiver 按 JS 自然的 brand check。
- `Shadow` 负责解析真声明，不能把继承成员、访问器当字段、`this.x = ...` 里首次出现的动态属性或 TS `declare` 当作已存在的运行时字段。静态同名与实例同名分别解析，也要遵守 JS 同一类的私有名限制。`Unique` 只添加私有辅助方法，不初始化新字段；写目标 readonly 约束也适用于 `Shadow` 的写引用。
- 公开桥接名与已有（含 TS 类型声明）或计划成员冲突即报错。`Overwrite` 与该 body 的其它规则冲突，即便它们优先级不同。应用成员编辑前固定原目标成员索引，不能依赖另一 Inmix 先运行去制造目标。TS 下游若需对新公开桥做类型检查，应对织入后的声明输入做类型检查或由宿主显式声明扩展类型；本库只交付自己的 d.ts，不替调用方生成目标包声明。
