# inmix

[English](README.md)

在 JavaScript 或 TypeScript ESM 执行前织入声明式修改。不必改目标文件：在独立文件里写带装饰器的 Inmix 类，把**源码文本**交给加载器，再把插件交给 `oxc-transformer`。宿主负责读取源码、解析依赖和处理产物。

## 开始使用

本库只提供 ESM，配套 `oxc-transformer@0.2.5`。支持 Node.js 22.19 及后续 22.x、Node.js 24+，以及具备跨源隔离与 WebAssembly threads 的浏览器。声明采用标准 TypeScript 装饰器，不启用 `experimentalDecorators`。

在 npm 注册表可获取 `inmix` 后，使用以下命令安装：

```sh
pnpm add inmix oxc-transformer@0.2.5
```

在 `rules/counter.inmix.ts` 声明以下规则，不要在运行时直接 import 该文件：

```ts
import { At, Inject, Inmix, Return, Shadow } from 'inmix'
import type { InjectionContext, ReturnSignal } from 'inmix'

@Inmix({ module: 'game/counter.js', class: 'Counter' })
class CounterInmix {
  @Shadow({ target: '#count', kind: 'field' })
  count!: number

  @Inject({ method: 'tick', at: At('HEAD') })
  beforeTick(ctx: InjectionContext): void | ReturnSignal<number> {
    if (ctx.args[0] === 0) return Return(this.count)
  }
}
```

目标 `game/counter.js` 是普通源码：

```js
export class Counter {
  #count = 5
  tick(delta) {
    return this.#count + delta + 1
  }
}
```

### Node.js：显式加载或快捷工厂

```ts
import { readFile } from 'node:fs/promises'
import { createInmixPlugin, loadInmixes } from 'inmix'
import { transform } from 'oxc-transformer'

const sources = [{
  id: 'rules/counter.inmix.ts',
  url: new URL('./rules/counter.inmix.ts', import.meta.url),
}]

async function read(url: URL, signal?: AbortSignal): Promise<string> {
  if (url.protocol !== 'file:') throw new TypeError('仅允许本地声明')
  return readFile(url, { encoding: 'utf8', ...(signal && { signal }) })
}

const loaded = await loadInmixes(sources, { read })
const plugin = createInmixPlugin(loaded)
// 等价：const plugin = await createInmixPlugin({ sources, read })

const target = new URL('./game/counter.js', import.meta.url)
const result = await transform('game/counter.js', await read(target), {
  sourceType: 'module', plugins: [plugin], codegen: { sourcemap: true },
})
if (result.errors.some(({ severity }) => severity === 'Error')) {
  throw new Error(result.errors.map(({ message }) => message).join('\n'))
}
// 由宿主保存 result.code 和可选的 result.map。
```

内存源码用 `{ id, code }`；`{ id, url }` 需要显式提供 `SourceReader`。模块 ID 是区分大小写、带 `.js`、`.mjs`、`.ts` 或 `.mts` 扩展名的项目相对 POSIX 路径，不是物理路径或 URL。是否允许读取某 URL 由 reader 决定；加载会向它转发可选的 `AbortSignal`，并在异步操作前后检查。使用冻结的 `loaded.targetModules` 与实际变换成功的模块清单对照。不相关文件原样通过。

### 浏览器：Fetch 和构建

```ts
import { createInmixPlugin } from 'inmix'
import { transform } from 'oxc-transformer'

async function read(url: URL, signal?: AbortSignal): Promise<string> {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new TypeError('仅允许 HTTP(S) 源码 URL')
  }
  const response = await fetch(url, {
    credentials: 'omit', redirect: 'error', ...(signal && { signal }),
  })
  if (!response.ok) throw new Error(`读取源码失败：${response.status}`)
  return response.text()
}

const declarationURL = new URL('./rules/counter.inmix.ts', location.href)
const targetURL = new URL('./game/counter.js', location.href)
const plugin = await createInmixPlugin({
  sources: [{ id: 'rules/counter.inmix.ts', url: declarationURL }], read,
})
const result = await transform('game/counter.js', await read(targetURL), {
  sourceType: 'module', plugins: [plugin],
})
if (result.errors.some(({ severity }) => severity === 'Error')) {
  throw new Error(result.errors.map(({ message }) => message).join('\n'))
}
```

如果目标是 `.ts`，从 `oxc-transformer` 另导入 `oxc_transform_typescript`，使用 `plugins: [plugin, oxc_transform_typescript()]`。

由打包工具提供 Oxc 的 WASM 和 Worker 资源。页面需使用 HTTPS 或 localhost，响应头设置 `Cross-Origin-Opener-Policy: same-origin` 和 `Cross-Origin-Embedder-Policy: require-corp`；检查 `crossOriginIsolated` 与 `SharedArrayBuffer`。Fetch 的 CORS 或 HTTP 失败由 reader 报告；缺少隔离或 WASM/Worker 资源是独立的宿主环境问题。织入不会隔离产物，只有可信输入的产物才应交给执行环境。

## 规则和匹配范围

类目标的 `method` 可以是实例方法名、带 `#` 的私有方法名，或 `{ name, kind, static }`；`kind` 默认 `method`，也可选择 `get` / `set`。用 `@Inmix({ module, function: 'name' })` 选择具名顶层函数时，处理方法必须声明 `static`，并省略 `method`。优先级 `priority` 默认为 `1000`；同优先级按清单、类及成员原有顺序应用。

| 规则 | 注入点和处理函数契约 |
| --- | --- |
| `Inject` | 指令与参数之后的 `HEAD`、显式 `RETURN`、自然 `TAIL`、独立调用前的 `INVOKE`；接收浅只读上下文。 |
| `Redirect` | `INVOKE`；先求值原 receiver、callee 和实参，再将 `{ receiver, callee, args }` 交给同步处理函数替换调用。 |
| `ModifyArg` | `INVOKE`；在后续实参求值前，用同步处理函数替换 `index` 处已有参数。 |
| `ModifyArgs` | `INVOKE`；同步处理函数接收只读实参数组并返回同长度数组，保留原调用 receiver。 |
| `ModifyVariable` | `LOCAL`；同步替换具名 `let` / `const` 带值初始化 (`INIT`)，或局部 `let` 的简单赋值 (`ASSIGN`)。 |
| `ModifyConstant` | `CONSTANT`；同步替换值位置上的字符串、有限数字（包括 `-0`）、布尔值或 `null`。 |
| `Shadow` / `Unique` | 绑定现有字段或方法，或者添加真正的私有辅助方法。处理函数的 `this.member` 需对应这两种声明之一。 |
| `Overwrite` | 替换普通方法体，保留签名、装饰器与原 directive；与该方法体其它变更冲突。 |
| `Accessor` / `Invoker` | 将空公共方法变为已声明字段的读/写方法，或通过具名 rest 参数转发现有方法。 |

示例：在 `adjust(value: number) { return value + 1 }` 上使用 `@ModifyArg({ method: 'emit', at: At('INVOKE', { callee: { receiver: 'this', member: 'send' } }), index: 0 })`，可修改 `this.send` 的第一个实参。在空方法 `readCount() {}` 上使用 `@Accessor({ field: '#count', mode: 'get' })`，可读取目标中的真实私有字段。

`Overwrite` 要求 async、静态性和简单参数的名称与顺序一致，不替换签名，也不覆盖构造器或访问器。桥接和 `Shadow` 只查找源码中的显式声明，不查继承或运行时创建的成员。不能写入 TypeScript `readonly` 字段；下游若需要新桥接方法的类型，应对织入产物做类型检查或显式补充扩展声明。

调用选择器区分 `{ from, name }`（具名或默认导入）、`{ function }`（模块内函数）、`{ global }`（裸全局）和 `{ receiver: 'this' | 'globalThis', member }`。不匹配 optional、计算属性、直接 `eval`、`super` 或动态调用。表达式调用改写拒绝 spread 实参，独立调用前观察不影响其 spread。生成器、匿名目标和类表达式不适用；构造器只支持 `HEAD` 观察，派生构造器还要求第一条可执行语句是唯一直接 `super()` 且无 TS 参数属性。

仅在 `HEAD`、`RETURN`、`TAIL` 的 `Inject` 处理函数内可直接 `return Return()` 或 `return Return(value)`；前者适用于无值目标，后者交付替代值。async 目标要发出信号，处理函数必须是 async；同步目标不能用 async 处理函数。普通处理函数返回不改变目标控制流。`ctx.args` 是进函数时的实际实参浅快照；`ctx.returnValue` 是显式返回已经求值（不额外 await）的原值；`ctx.locals` 是局部值而不是可写绑定槽。

### 切片、注入点 ID、局部捕获和运行时全局

```ts
import { At, Inject, Inmix, Slice } from 'inmix'
import type { InjectionContext } from 'inmix'

@Inmix({ module: 'game/work.js', class: 'Worker', globals: ['trace'] })
class TraceInmix {
  @Slice({
    id: 'work',
    from: At('INVOKE', { callee: { function: 'begin' } }),
    to: At('INVOKE', { callee: { function: 'end' } }),
  })
  @Inject({
    method: 'run',
    at: [
      At('INVOKE', { callee: { function: 'check' }, id: 'check', slice: 'work', ordinal: 0 }),
      At('RETURN', { id: 'exit' }),
    ],
    locals: { current: 'total' }, require: 2, expect: 2,
  })
  observe(ctx: InjectionContext): void {
    trace(ctx.pointId, ctx.locals.current)
  }
}
```

第一条选择器匹配 `begin()` 与 `end()` 之间的第一个 `check()`，第二条独立地观察 `return`。切片双端包含，仅限制搜索范围；边界须唯一。先过滤切片、再应用 `ordinal`，最后检查本规则的总命中数：`require` 默认为 `1`，`expect` 指定精确计数。`require: 0` 不忽略坏边界、捕获错误或冲突。`ctx.pointId` 标记选择器而不是节点；同一选择器的多次命中共享 ID。`total` 必须是此处可见且已确定初始化的目标函数局部绑定；在 `RETURN` 点先求值原返回表达式，再取局部快照。

由**目标运行时**提供 `trace`，独立做 TypeScript 检查时还需环境类型。构建不读取、不挂载运行时全局。如果目标同名绑定会遮蔽自由引用，则变换报错。

处理函数的裸全局默认允许 `globalThis`、`undefined`、`NaN`、`Infinity`、`Boolean`、`Number`、`String`、`Object`、`Array`、`Math`、`JSON`、`Promise`、`Symbol`、`Error`、`TypeError`、`console`。其它裸名称须列入 `globals`，也可明确访问对象，如 `globalThis.trace(...)`。两种调用各自保留 JavaScript 的 receiver 语义。

### 结果与诊断

检查 Oxc 的 `errors`，并捕获加载或织入失败。`InmixError`（织入时可能在 Oxc 错误的 `cause` 中）通过 `issues` 提供稳定代码、源位置，以及可用的目标位置、规则、点 ID、切片 ID 和关联位置。位置是零基、半开的 UTF-16 区间。匹配模块原子提交；插件应放在 TypeScript、装饰器和目标语法 lowering 之前。可选的 Oxc source map 只映射目标文本，合成节点不伪造 Inmix 源位置。

加载不执行声明。只支持规定的声明语法和可擦除类型；处理函数实际使用的 ESM 值导入会迁移并重基相对路径，解析依赖仍由宿主负责。不提供目录发现、运行时 loader、JSX、CJS、legacy 装饰器或 Java 字节码/配置兼容。

## 开发

仓库内的 `examples/README.md` 提供可运行的 Node.js 和 Web 示例。两个宿主会对比同一程序织入前后的结果。

```sh
pnpm install --frozen-lockfile
pnpm run fmt:check
pnpm run lint
pnpm test
pnpm run build
pnpm pack --dry-run --json
```

`src/index.ts` 仍是唯一发布入口，不提供内部模块的子路径。模块职责见仓库内的 `src/README.md`，原始规范和拆分计划见 `docs/plans/`。
