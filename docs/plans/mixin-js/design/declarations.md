# 装饰器声明契约

Mixin 声明使用 [TC39 装饰器提案](https://github.com/tc39/proposal-decorators/blob/a81149ffa1253601329b64542123ac52f839d139/README.md) 的类和类元素语法、普通 ESM import。**装饰器只是本库静态读取的标记，不执行 Stage 3 运行时过程。** 导出的标记函数具备保留类/方法类型的标准装饰器签名；误把 Mixin 声明作为运行时程序执行时直接说明用错入口，不做自动织入或动态登记。TS 独立类型检查使用标准装饰器模式，不用 legacy、参数装饰器或 `emitDecoratorMetadata`。

```ts
import { At, Inject, Mixin, Return, Shadow, type InjectionContext, type ReturnSignal } from 'mixin-js'

@Mixin({ module: 'game/counter.js', class: 'Counter' })
class CounterMixin {
  @Shadow({ target: '#count', kind: 'field' })
  count!: number

  @Inject({ method: 'tick', at: At('HEAD') })
  beforeTick(ctx: InjectionContext): void | ReturnSignal<number> {
    if (ctx.args[0] === 0) return Return(this.count)
    return
  }
}
```

此例的目标 `tick` 返回数值。返回类型表达处理函数可以继续，也可以用带数值的信号结束目标；不是给装饰器配置开关。上下文只读。`Return` 的导入绑定、允许位置和异步约束见 [返回控制信号](injectors.md#inject-的控制流)。

- 每个源码可包含多个具名 `@Mixin` 类；其顶层只含 import、Mixin 类声明（允许具名导出）及 TS 可擦除类型。类无父类、构造器、static block 或初始化副作用。除规则成员外不能在类体添加未声明角色的成员。Mixin 用于编译，不由应用运行时 import。
- 标记以 import 的实际绑定识别：支持从 `mixin-js` 的具名导入/别名；拒绝重绑定、namespace 访问、凭名字猜测和混用其它装饰器。每个成员只允许一个行为规则；[附加 `@Slice`](selection.md#切片声明) 可和一个注入器共存，不单独执行。`At(...)` 仅可嵌在注入器的 `at` 或切片的 `from` / `to` 中，同样按导入绑定识别。
- `@Mixin({ module, class, priority?, globals? })` 选具名顶层类，或 `@Mixin({ module, function, priority?, globals? })` 选具名顶层函数声明；两个目标字段互斥。`priority` 是安全整数，默认 1000。`module` 是 [加载设计](loading.md) 中的精确文件 ID，`globals` 只声明该 Mixin 中外部 [运行时全局](globals.md) 的名字。允许具名导出，不用默认导出字符串推断匿名定义。忽略 TS 无 body 的 overload 声明；多个具同名 body/类为歧义。类表达式、箭头变量、继承查找、匿名/计算成员和混淆名恢复不属于选择契约。
- 注入器接收一个字面量选项对象。类目标的 `method` 是方法名（实例）或 `{ name, kind?: 'method' | 'get' | 'set', static?: boolean }`（默认 `method`、`false`）；类构造器用字符串 `'constructor'`。声明处 `#name` 用含 `#` 的字符串表明是真实私有成员。函数目标省略 `method`，不借载体方法名猜测。每条规则只选一个目标方法/函数，但可选中其中多个注入点。
- `Inject`、`Redirect`、`ModifyArg`、`ModifyArgs`、`ModifyVariable`、`ModifyConstant` 的参数及各 `At` 的字段见 [注入器](injectors.md)；成员装饰器见 [成员规则](members.md)。注入器/覆盖/辅助的处理函数是有 body 的普通类方法（可用 TS 可擦除类型）；实例目标用实例声明、静态目标和顶层函数目标用静态声明，顶层函数规则不允许借用 `this`。异步/生成器适用参见对应规则。
- DSL 值允许静态字符串、布尔、有限数字、`null` 数据值、键唯一的对象、相应 `At(...)` 和明确允许的字面量数组（`at`、`globals`）。各点类型、选项及 [局部捕获映射](injectors.md#局部变量捕获) 都不求值；拒绝未知键、计算属性、spread、可疑对象原型键、变量和模板插值。类型参数/注解不参与目标匹配；`null` 只是可匹配的源码字面值，省略可选项使用 `undefined`。
- 支持的目标源码是 `.js` / `.mjs` / `.ts` / `.mts` 的 ESM；TS 的目标声明原样保留直到下游 Oxc pass。插件第一段处理原始声明和目标，TS/装饰器 lowering、minify 取决于宿主随后选的 passes。非 Mixin 的目标装饰器不执行也不改写标记；P01/P07 要证明保留和顺序，不承诺替宿主编译 legacy 装饰器、CJS 或 JSX。

## 切片、注入点 ID 与局部捕获

目标 `game/counter.js` 的源码：

```js
function begin() {}
function checkpoint() {}
function end() {}

export class Counter {
  tick() {
    let total = 1
    checkpoint()
    begin()
    total += 1
    checkpoint()
    end()
    checkpoint()
    return ++total
  }
}
```

Mixin 通过 `@Slice` 把 `checkpoint` 限定在 `begin` 和 `end` 之间。另一个 `RETURN` 选择器不受该具名切片限制。`traceTick` 由目标运行环境提供；若独立做 TS 类型检查，由宿主随项目提供对应的环境声明。

```ts
import { At, Inject, Mixin, Slice, type InjectionContext } from 'mixin-js'

@Mixin({ module: 'game/counter.js', class: 'Counter', globals: ['traceTick'] })
class TickTraceMixin {
  @Slice({
    id: 'work',
    from: At('INVOKE', { callee: { function: 'begin' } }),
    to: At('INVOKE', { callee: { function: 'end' } }),
  })
  @Inject({
    method: 'tick',
    at: [
      At('INVOKE', { id: 'checkpoint', slice: 'work', callee: { function: 'checkpoint' }, ordinal: 0 }),
      At('RETURN', { id: 'exit' }),
    ],
    locals: { current: 'total' },
    require: 2,
    expect: 2,
  })
  observe(ctx: InjectionContext): void {
    traceTick(ctx.pointId, ctx.locals.current)
  }
}
```

预期 `traceTick` 依次收到 `("checkpoint", 2)`、`("exit", 3)`；第二次捕获发生在 `++total` 求值之后，原 `tick()` 仍返回 `3`。两个切片外的 `checkpoint()` 保持原样。
