# 运行时全局变量与函数

R11 允许织入代码引用目标程序运行环境里已有的全局值，也允许选择目标源码里对全局函数的调用。**本库不在构建期访问这些值，也不安装运行时全局。** 构建端全局对象不一定与产物运行端相同；这里的全局指运行时的 [ECMAScript 全局环境](https://tc39.es/ecma262/#sec-global-environment-records)，不是目标 ESM 的模块内绑定。

## 处理函数中的全局引用

- **裸标识符**：处理函数源码中没有对应词法值绑定的标识符，只有属于默认允许名单，或列于其 `@Mixin({ ..., globals: ['appFlags', 'traceTick'] })` 字面量清单时才允许。默认识别 `globalThis`、`undefined`、`NaN`、`Infinity`、`Boolean`、`Number`、`String`、`Object`、`Array`、`Math`、`JSON`、`Promise`、`Symbol`、`Error`、`TypeError`、`console`；其它名称须显式声明或通过全局对象访问。清单只收互不重复的 JS 标识符名，内容不是变量值或函数对象，不覆盖已有词法绑定。加载集合只保存名字与引用位置，未声明的自由名称报 `BINDING`。
- **全局对象成员**：直接写 `globalThis.appFlags` 或 `globalThis.traceTick(...)` 已明确使用全局对象，不必再列属性名。`globalThis` 自身必须按词法解析；若原处理函数中是局部变量，则按原绑定处理。对象属性不是全局词法绑定，不能把裸 `traceTick(...)` 改写成 `globalThis.traceTick(...)`，反之亦然。
- **迁移不改绑定**：合入后，原全局裸引用（包括 `globalThis`）必须在各实际宿主作用域仍解析为全局。目标参数、局部或模块值绑定遮蔽同名时，报 `BINDING` 并指出遮蔽位置，不自动抓住同名值或重写全局查找。词法卫生检查覆盖注入器、`Overwrite` 和 `Unique`，也为内部合成绑定预留自由名称。
- **运行时行为**：保留用户处理函数显式的 JS 读、赋值及调用，不预读、预绑定、缓存或替换全局。缺失的裸名称、`typeof` 检查、属性访问器、不可调用值、赋值失败与异常，按 JS 规则在执行点生效；成员形式保留全局对象 receiver，裸调用不赋予该 receiver。调用方负责在目标执行环境提供依赖及 TS 环境类型（例如宿主的 `.d.ts`），构建不验证环境中实际值。允许名单负责识别显式依赖，不是沙箱，不放宽 direct `eval` 等限制。

例如，`if (appFlags.trace) traceTick(ctx.pointId)` 通过同一个 `@Mixin` 的 `globals` 声明两个裸名称；`globalThis.traceTick(ctx.pointId)` 保留此对象上的方法调用。没有使用这些名字的规则不增加任何运行时全局依赖，不要求挂载 Mixin 处理函数或回调表。

## 匹配目标源码中的全局调用

| `At('INVOKE', { callee: … })` | 匹配条件 |
| --- | --- |
| `{ global: 'fetch' }` | 普通裸调用 `fetch(...)`，在原目标语义中没有模块、导入、参数或局部的运行时值绑定；不同于 `{ function: 'fetch' }` 选模块内声明。 |
| `{ receiver: 'globalThis', member: 'fetch' }` | 普通的 `globalThis.fetch(...)`，且引用的 `globalThis` 没有被目标词法绑定遮蔽。 |

选择器本身就是对**目标**名称的显式声明，不要求将名称再加入处理函数的 `globals`。按原 AST 和值绑定匹配，不读取真实全局，不将同名的局部、导入或模块函数当成全局。只按 [调用注入器矩阵](injectors.md#规则矩阵) 支持的形状处理；不搜索原生或宿主函数体，不匹配动态属性、别名、`new`、direct `eval` 或 optional 调用。`Redirect` / `ModifyArg` / `ModifyArgs` 保持矩阵规定的 receiver、getter、实参求值顺序。验收见 [A12](../acceptance.md#a12-运行时全局变量与函数)。
