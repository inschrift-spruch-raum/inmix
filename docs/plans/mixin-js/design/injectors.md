# 注入器、注入点与 JS 执行语义

注入器共用 [`method`、静态性和声明规则](declarations.md)；`at`、点 ID、`@Slice` 和计数顺序见 [选择过程](selection.md)。加载不求值源码。返回控制信号仅属于 `Inject`，其它规则的返回值按下表解释。

## 注入点

| 写法 | 可匹配的原始源码 |
| --- | --- |
| `At('HEAD')` | 函数体 directive 之后第一个可执行位置；默认参数求值已发生。构造器特殊规则见下文。 |
| `At('RETURN', { ordinal? })` | 每个属于当前函数的显式 `return`。先求值其返回表达式（没有则是 `undefined`），再做回调。 |
| `At('TAIL')` | 函数体自然走到结尾；不是最后一个文本 `return`，不会在显式 `return` 或异常路径上运行。就源码结构有一个点，不推断可达性。 |
| `At('INVOKE', { callee, ordinal? })` | 非 optional 的普通 `CallExpression`。`callee` 可为 `{ from, name }`（按原目标 import specifier 与导入名，包含 `default`）、`{ function }`（模块内具名函数绑定）、`{ receiver: 'this', member }`（直接 `this.method()`），或 [全局裸调用 / `globalThis` 成员调用](globals.md#匹配目标源码中的全局调用)。按绑定区分这些形态，不匹配假同名的遮蔽引用、computed、`super`、构造调用、动态 import 或 direct `eval`。 |
| `At('LOCAL', { name, write, ordinal? })` | `write: 'INIT'` 是具名 `let` / `const` 的带值初始化；`write: 'ASSIGN'` 是局部 `let` 绑定的简单 `=`。切片范围内同名不同局部绑定报歧义；参数、外层、解构和复合赋值不匹配此改写协议。观察局部值使用 [局部捕获](#局部变量捕获)。 |
| `At('CONSTANT', { value, ordinal? })` | 当前函数值位置上的字符串、布尔、`null` 或有限数字；负数按完整一元负号值表达式匹配，区分 `-0`。不改指令字面量、属性键、模块 specifier、TS 类型、正则、BigInt 或对象字面量整体。 |

表达式调用注入器不改写 optional 调用、spread 实参或动态调用；独立调用前的 `Inject` 不改写原调用，允许保留其 spread。候选已明确选中但实现形态不合法时报告 `UNSUPPORTED`，不能用 `require: 0` 吞掉。

## 规则矩阵

| 装饰器 | 适用点与处理函数参数 | 结果与可观察顺序 |
| --- | --- | --- |
| `Inject` | `HEAD` / `RETURN` / `TAIL`；`INVOKE` 仅普通独立调用语句的前方。传入只读 `InjectionContext`，可用 `locals` 声明要读取的目标局部值。 | 仅在适用点消费直接返回的信号。调用前注入在 callee/实参求值前，只观察，不支持返回信号。 |
| `Redirect` | `INVOKE`；同步处理函数接收 `{ receiver, callee, args }`。 | 原 receiver、callee（含 getter）与实参各求值一次，顺序原样，然后用处理函数结果替代调用结果。不调用原 callee，也不先检查其可调用性；bare callee 的 receiver 为 `undefined`。 |
| `ModifyArg` | `INVOKE`；选项 `index` 是非负安全整数，在每个选中的调用处必须已有该实参；同步处理函数接收旧值。 | 正常 callee/receiver 解析不变；所选原参数求值后立刻取处理函数返回值，再求后续参数。这是自定义 JS 语义，不模拟 JVM 操作数栈。 |
| `ModifyArgs` | `INVOKE`；无 spread；同步处理函数接收已求值的位置参数数组，只读视图。 | callee 解析一次，原实参全部按序求值一次，再由处理函数返回同长度数组；读返回元素形成新数组并转交原调用，receiver 不变。不返回数组/长度不符抛 `TypeError`，不调用原 callee。 |
| `ModifyVariable` | `LOCAL`；同步处理函数接收初始化值/赋值右侧值。 | 改值发生在初始化/写入之前，保留原绑定和 TDZ；一次原值求值，赋值表达式结果为实际写入值。 |
| `ModifyConstant` | `CONSTANT`；同步处理函数接收原常量。 | 在原值表达式位置换成返回值；无新增求值路径。 |

表达式规则可在普通或 async 目标中使用，同步处理函数的返回值按普通 JS 值转交，不隐式 await 或解包 Promise。选中 `await` 等作用域敏感表达式时保持它们位于目标原执行体，临时保存 receiver / callee / 实参，不用把原表达式搬进另一个函数的方式实现。`ModifyArgs` 可保留原调用形式并展开已校验的新数组，因此按标准数组内建行为运行；运行时篡改内建迭代协议不在契约内。生成的内建调用同样受 [词法校验](weaving.md) 约束。

## Inject 的控制流

### 只读输入与处理函数返回类型

```ts
export interface InjectionContext {
  readonly args: readonly unknown[]
  readonly returnValue: unknown
  readonly pointId: string | undefined
  readonly locals: Readonly<Record<string, unknown>>
}

declare const returnSignal: unique symbol
export type ReturnSignal<T> = { readonly [returnSignal]: true; readonly value: T }
export declare function Return(): ReturnSignal<void>
export declare function Return<T>(value: T): ReturnSignal<T>
```

- `args` 是目标入体时实际 `arguments` 的浅快照：缺参不补位，默认值不写进快照，随后改写 `arguments` 不影响它。每个回调获得独立浅拷贝。`returnValue` 在 `RETURN` 为已求值的原返回值（未额外 await），其它位置为 `undefined`；需要读取具体类型时在处理函数内收窄。类的 `this` 仍来自目标。派生构造器可在直接 `super()` 前捕获 `arguments`，但此时不读取 `this` 也不运行回调。
- `pointId` 是 [本次命中对应的选择器 ID](selection.md#注入点-id)，没有则为 `undefined`。`locals` 总是只读的捕获结果，没有声明捕获则是空记录。两者不提供目标控制方法。
- 是否可能发出信号以及载荷类型，都在处理函数的返回类型中表达：只观察可用 `void`，可能提前返回可用 `void | ReturnSignal<T>`，异步写为 `Promise<void | ReturnSignal<T>>`。允许省略注解并由 TypeScript 推断；已有目标签名时，可用 `ReturnType<...>`（异步载荷用 `Awaited<ReturnType<...>>`）复用类型。原来的 `cancellable` 是非法选项，`InjectionContext` 不再有泛型或控制方法。
- `T` 描述替换目标返回值的载荷，不给上下文的原值重新标注类型。普通 TS 类型检查验证处理函数注解与返回表达式的相容性；织入器不用 TS 项目类型检查器，不承诺跨文件推导或验证全部可赋值关系。类型注解本身不触发目标返回；纯 JS 和无注解 TS 同样支持按下述源码形式发出信号。

### 局部变量捕获

借鉴 Java Mixin [`LocalCapture`](https://github.com/SpongePowered/Mixin/blob/4053421aa10aaac6127d969028a29c94fe3054f6/src/main/java/org/spongepowered/asm/mixin/injection/callback/LocalCapture.java) 的按点取值，改用 JS 词法绑定，不按 JVM 局部槽或 TS 类型猜测。

- `@Inject({ …, locals: { 别名: "目标绑定名" } })` 按静态映射捕获。别名是安全且唯一的对象键，值是合法 JS 绑定标识符名；属性放进 `ctx.locals`，不会隐式变成处理函数的同名自由变量。其它注入器不接受 `locals`，此接口不复用 `ModifyVariable` 的赋值选择器。
- 对**每个命中位置**，在目标原作用域按 JS 规则解析名称：取实际可见的最近绑定；不同分支可各自捕获其可见的同名局部。支持本次函数的参数、`var` / `let` / `const`、解构引入的绑定、循环和 `catch` 的局部绑定；不把外层函数、模块绑定、全局、对象成员或离开作用域的值当成局部。实际参数列表仍看 `ctx.args`；捕获参数提供该参数当前绑定值（含默认值或后来赋值）。
- 使用原 AST 和词法绑定证明所选位置上的绑定已初始化；不能只看声明源位置。`var` 在进入函数时已初始化（尚未赋值时可为 `undefined`），其余按实际作用域及初始化路径判断，如循环迭代体和 `catch` 体。已进入 TDZ 的内层同名绑定不回退至外层。缺失、绑定归属错误、TDZ 或无法证明合法读取时报 `BINDING`，指出捕获名、命中位置和关联声明；禁止把缺失伪装成 `undefined`，也不因 `require: 0` 跳过已命中的错误。
- 在每次回调调用前，在原目标的控制层读取局部：`HEAD` 在参数初始化后（合法派生构造器在 `super()` 后），`RETURN` 在原返回表达式求值后，`TAIL` 在自然结尾离开当前函数体作用域前，`INVOKE` 在原调用的 callee / 实参求值前。不移动或重复局部 initializer。每次回调取独立浅快照，基础值不随之后赋值变化，对象保留 JS 引用；不传引用槽、不写回目标绑定。

### 直接返回与适用位置

- 仅接受当前 `@Inject` 处理函数里的 `return Return()` 或 `return Return(value)`（可带括号；值表达式按 JS 规则求值一次）。按来自 `mixin-js` 的实际具名导入绑定识别 `Return` 与别名，其他同名函数仍是普通调用。不接受多实参、spread、optional call、`return await Return(...)`、把信号存入变量或交给 helper，也不允许在嵌套函数、闭包、回调或其它规则里使用。发现非法用法在加载期报 `DECLARATION`，保留用法位置，不留运行时兜底。
- 信号仅适用于非构造器的 `HEAD` / `RETURN` / `TAIL`。`Return()` 结束无值目标：setter、显式 `void` / `undefined`（async 为 `Promise<void>` / `Promise<undefined>`），或没有返回注解且原函数没有带表达式的 `return`；不扫描嵌套函数。`Return(value)` 结束允许返回该值的目标并交付该值，显式 `Return(undefined)` 仍是带参形式，不表示保留原值。无信号才保留原路径和原返回值。
- 织入时检查能从目标源码确认的冲突：无值目标用 `Return()`；有值目标不接受 `Return()`；显式 `never` / `Promise<never>` 不能接受信号；明确不相容的载荷（如目标注解 `number`、信号表达式为字符串字面量）应报错。不能仅凭复杂 TS 类型注解推定无值；载荷一般可赋值关系由调用方遵循目标返回契约。信号位于不支持的点、目标形态或 async 组合时，报 `UNSUPPORTED`，附声明和目标位置。

### 求值与传播

- 普通返回值（包括 `false`、`undefined`、类似信号的对象）只结束处理函数，不影响随后的目标路径。生成代码仅把已验证的直接 `Return` 调用降为当前回调局部的私有信号载体，并用本次调用产生的身份辨认真正返回的载体，不探测普通值的属性或真假。处理函数正常完成后才消费信号；若其 `finally` 改成普通返回或抛错，先前构造的信号不生效。信号不外泄，产物不保留这些 `Return` 调用，不为信号引入运行时导入或挂载。
- 按优先级运行同点处理函数，在首个有效信号处停止余下处理函数，从目标所在的控制层级 `return`。显式 `RETURN` 先单次求值原返回表达式；若没有信号，仍交付原结果。有信号则换成载荷或无值返回；目标原有 `try/finally` 仍可覆盖结果。`finally` 中的另一条显式 `return` 是另一注入点，不把 `RETURN` 当作 Promise settle。
- 同步目标仅允许同步处理函数。async 目标使用返回信号时要求处理函数声明为 `async`；仅观察的处理函数可同步或异步。同步处理函数的普通返回不额外 await；异步处理函数在原注入点按顺序 await，正常完成后再判断信号。目标保持原 Promise 返回协议；不为读取原值而额外 await，异常或拒绝沿目标原有 `try/catch/finally` 传播。
- 构造器依旧只支持 `HEAD` 观察。基类在 directive 之后；派生类仅当 directive 后第一条可执行语句是唯一的直接 `super(...)` 表达式语句，且没有 TS 参数属性时，才在该语句之后执行回调。其它构造器形态、表达式注入器作用于构造器，以及生成器/异步生成器目标或处理函数都在变换期拒绝。
