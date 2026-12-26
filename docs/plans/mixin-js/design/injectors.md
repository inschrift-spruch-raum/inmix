# 注入器、注入点与 JS 执行语义

注入器共用 [`method`、静态性和声明规则](declarations.md)，每个选项含 `at: At(...)`、可选 `require` / `expect`；匹配和组合见 [织入](weaving.md)。没有返回信号对象或代码求值。所有列入规则在交付内，而非候选清单。

## 注入点

| 写法 | 可匹配的原始源码 |
| --- | --- |
| `At('HEAD')` | 函数体 directive 之后第一个可执行位置；默认参数求值已发生。构造器特殊规则见下文。 |
| `At('RETURN', { ordinal? })` | 每个属于当前函数的显式 `return`。先求值其返回表达式（没有则是 `undefined`），再做回调。 |
| `At('TAIL')` | 函数体自然走到结尾；不是最后一个文本 `return`，不会在显式 `return` 或异常路径上运行。就源码结构有一个点，不推断可达性。 |
| `At('INVOKE', { callee, ordinal? })` | 非 optional 的普通 `CallExpression`。`callee` 可为 `{ from, name }`（按原目标 import specifier 与导入名，包含 `default`）、`{ function }`（模块内具名函数绑定）或 `{ receiver: 'this', member }`（直接 `this.method()`）。按绑定识别前两种，不匹配假同名的遮蔽引用；不匹配 computed、`super`、构造调用、动态 import 或 direct `eval`。 |
| `At('LOCAL', { name, write, ordinal? })` | `write: 'INIT'` 是具名 `let` / `const` 的带值初始化；`write: 'ASSIGN'` 是对同一唯一局部 `let` 绑定的简单 `=`；同名不同局部绑定歧义，参数、外层、解构和复合赋值不匹配此协议。 |
| `At('CONSTANT', { value, ordinal? })` | 当前函数值位置上的字符串、布尔、`null` 或有限数字；负数按完整一元负号值表达式匹配，区分 `-0`。不改指令字面量、属性键、模块 specifier、TS 类型、正则、BigInt 或对象字面量整体。 |

表达式调用注入器不改写 optional 调用、spread 实参或动态调用；独立调用前的 `Inject` 不改写原调用，允许保留其 spread。候选已明确选中但实现形态不合法时报告 `UNSUPPORTED`，不能用 `require: 0` 吞掉。

## 规则矩阵

| 装饰器 | 适用点与处理函数参数 | 结果与可观察顺序 |
| --- | --- | --- |
| `Inject` | `HEAD` / `RETURN` / `TAIL`；`INVOKE` 仅普通独立调用语句的前方。参数为一个 `InjectionContext`，可选 `cancellable`（默认 `false`）。 | 回调规则见下节。调用前注入在 callee/实参求值前；不加提前返回分支。 |
| `Redirect` | `INVOKE`；同步处理函数接收 `{ receiver, callee, args }`。 | 原 receiver、callee（含 getter）与实参各求值一次，顺序原样，然后用处理函数结果替代调用结果。不调用原 callee，也不先检查其可调用性；bare callee 的 receiver 为 `undefined`。 |
| `ModifyArg` | `INVOKE`；选项 `index` 是非负安全整数，在每个选中的调用处必须已有该实参；同步处理函数接收旧值。 | 正常 callee/receiver 解析不变；所选原参数求值后立刻取处理函数返回值，再求后续参数。这是自定义 JS 语义，不模拟 JVM 操作数栈。 |
| `ModifyArgs` | `INVOKE`；无 spread；同步处理函数接收已求值的位置参数数组，只读视图。 | callee 解析一次，原实参全部按序求值一次，再由处理函数返回同长度数组；读返回元素形成新数组并转交原调用，receiver 不变。不返回数组/长度不符抛 `TypeError`，不调用原 callee。 |
| `ModifyVariable` | `LOCAL`；同步处理函数接收初始化值/赋值右侧值。 | 改值发生在初始化/写入之前，保留原绑定和 TDZ；一次原值求值，赋值表达式结果为实际写入值。 |
| `ModifyConstant` | `CONSTANT`；同步处理函数接收原常量。 | 在原值表达式位置换成返回值；无新增求值路径。 |

表达式规则可在普通或 async 目标中使用，同步处理函数的返回值按普通 JS 值转交，不隐式 await 或解包 Promise。选中 `await` 等作用域敏感表达式时保持它们位于目标原执行体，临时保存 receiver / callee / 实参，不用把原表达式搬进另一个函数的方式实现。`ModifyArgs` 可保留原调用形式并展开已校验的新数组，因此按标准数组内建行为运行；运行时篡改内建迭代协议不在契约内。生成的内建调用同样受 [词法校验](weaving.md) 约束。

## Inject 的控制流

- `InjectionContext<T = unknown>` 提供 `args: readonly unknown[]`（函数入体时从实际 `arguments` 取浅快照；缺参不补进数组，默认值不改写已传值，目标体随后重赋 `arguments` 属性不影响快照）、`returnValue: T | undefined`（在 `RETURN` 为已求值的原返回值，其他点为 `undefined`）、`cancel()`、`setReturnValue(value: T)`。每次回调有独立的 args 浅拷贝与控制状态；普通 `return` 只结束处理函数。类的 `this` 来自目标，`ctx` 不代替成员绑定。派生构造器可在其直接 `super()` 前捕获 `arguments`，但这一步不读 `this` 也不执行回调。
- `cancellable: true` 仅能用在非构造器的 `HEAD` / `RETURN` / `TAIL`。`cancel()` 停止剩余同点回调和之后的目标路径：在 `RETURN` 保留已求值返回值，其他点返回 `undefined`。`setReturnValue(value)` 取消并改用该值，即使显式传 `undefined`；同一次回调内最近的 `setReturnValue` 有效，之后的 `cancel()` 不清空它。不可取消或回调结束后调用控制方法抛可定位的 `TypeError`；上下文不传给下一回调。
- 同步目标仅允许同步 `Inject` 方法。async 目标可运行同步处理函数（不引入 `await`）；显式 async 处理函数在原点顺次 await，取消在它正常完成后检查。同步声明返回一个普通值（包括 Promise）仍不是信号，不被 await；后来试图使用过期控制能力仍失败。异常或拒绝沿目标的原 `try/catch/finally` 传播，取消不盖住异常；`RETURN` 对 async 原返回值不擅自多 await。
- 生成 `RETURN` 替代块时先存一次原返回值，再按既定顺序调用，最后在原控制层 `return`。`try` 中的回调在其 `finally` 前执行，`finally` 可按原 JS 规则替代返回；`finally` 的另一个显式 return 是另一个点。不将 `RETURN` 解释成 Promise settle 或函数完成回调。
- 构造器只能 `HEAD` 观察、不能取消。基类在 directive 之后；派生类仅当 directive 后第一条可执行语句是唯一的直接 `super(...)` 表达式语句，且没有 TS 参数属性时，才在该语句之后注入。其它构造器形态、表达式注入器作用于构造器，以及生成器/异步生成器目标或处理函数都须在变换期拒绝，不改变对象初始化、生成器协议或函数的 async 标记。
