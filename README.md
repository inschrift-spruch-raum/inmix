# inmix

[简体中文](README.zh.md)

Weave declarative changes into JavaScript or TypeScript ESM before it runs. Write a separate decorated Inmix class, load its **source text**, and pass the resulting plugin to `oxc-transformer`. The target files are not modified. The host supplies source I/O, resolves imports, and decides what to do with the output.

## Getting started

Use `inmix` with its exact peer, `oxc-transformer@0.2.5`. The library is ESM-only and supports Node.js 22.19+ on the 22.x line, Node.js 24+, and cross-origin-isolated browsers with threaded WebAssembly. The examples use standard TypeScript decorators, not `experimentalDecorators`.

When `inmix` is available in your npm registry, install it with its peer:

```sh
pnpm add inmix oxc-transformer@0.2.5
```

Write a declaration in `rules/counter.inmix.ts`; do not import this file at runtime:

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

The target, `game/counter.js`, is ordinary input:

```js
export class Counter {
  #count = 5
  tick(delta) {
    return this.#count + delta + 1
  }
}
```

### Node.js: explicit loading or a shortcut

```ts
import { readFile } from 'node:fs/promises'
import { createInmixPlugin, loadInmixes } from 'inmix'
import { transform } from 'oxc-transformer'

const sources = [{
  id: 'rules/counter.inmix.ts',
  url: new URL('./rules/counter.inmix.ts', import.meta.url),
}]

async function read(url: URL, signal?: AbortSignal): Promise<string> {
  if (url.protocol !== 'file:') throw new TypeError('Local declarations only')
  return readFile(url, { encoding: 'utf8', ...(signal && { signal }) })
}

const loaded = await loadInmixes(sources, { read })
const plugin = createInmixPlugin(loaded)
// Equivalent: const plugin = await createInmixPlugin({ sources, read })

const target = new URL('./game/counter.js', import.meta.url)
const result = await transform('game/counter.js', await read(target), {
  sourceType: 'module',
  plugins: [plugin],
  codegen: { sourcemap: true },
})
if (result.errors.some(({ severity }) => severity === 'Error')) {
  throw new Error(result.errors.map(({ message }) => message).join('\n'))
}
// The host can now save result.code and optional result.map.
```

Use `{ id, code }` for in-memory declarations. Use `{ id, url }` with an explicit `SourceReader` for other sources. IDs are exact, case-sensitive, project-relative POSIX paths ending in `.js`, `.mjs`, `.ts` or `.mts`; they are not filesystem or URL identities. The reader controls which URLs may be opened. An optional `AbortSignal` is forwarded to the reader and checked around asynchronous work. `loaded.targetModules` is frozen: compare it with the filenames your build actually transformed. An unrelated filename is left unchanged.

### Browser: fetch and build

```ts
import { createInmixPlugin } from 'inmix'
import { transform } from 'oxc-transformer'

async function read(url: URL, signal?: AbortSignal): Promise<string> {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') {
    throw new TypeError('Expected HTTP(S) source URLs')
  }
  const response = await fetch(url, {
    credentials: 'omit', redirect: 'error', ...(signal && { signal }),
  })
  if (!response.ok) throw new Error(`Source response: ${response.status}`)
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

For a `.ts` target, also import `oxc_transform_typescript` from `oxc-transformer` and use `plugins: [plugin, oxc_transform_typescript()]`.

Use a bundler that serves Oxc’s WebAssembly and worker assets. Serve the app over HTTPS or localhost and send `Cross-Origin-Opener-Policy: same-origin` and `Cross-Origin-Embedder-Policy: require-corp`. Check `crossOriginIsolated` and `SharedArrayBuffer`. CORS/HTTP errors from fetching a declaration pass through the reader; missing isolation or WASM/worker assets is a separate host setup failure. This library does not sandbox the generated program. Only run output from trusted inputs.

## Rules and source matching

Class targets use an ordinary method name, `'#private'`, or `{ name, kind, static }`; `kind` defaults to `method` and can also be `get` or `set`. A named top-level function target uses `@Inmix({ module, function: 'name' })` with static rule methods that omit `method`. `priority` defaults to `1000`; ties keep manifest, class and member order.

| Rule | Supported source and handler contract |
| --- | --- |
| `Inject` | `HEAD` after directives and parameters, explicit `RETURN`, natural `TAIL`, or `INVOKE` before an independent call statement. Receives a shallow read-only `InjectionContext`. |
| `Redirect` | `INVOKE`; a synchronous handler receives `{ receiver, callee, args }` after the original receiver, callee and arguments are evaluated, and replaces the call. |
| `ModifyArg` | `INVOKE`; a synchronous handler replaces the existing argument at zero-based `index` before later arguments evaluate. |
| `ModifyArgs` | `INVOKE`; a synchronous handler receives the read-only argument array and must return an array of the original length. The original receiver is retained. |
| `ModifyVariable` | `LOCAL`; synchronously replaces a named `let`/`const` initializer (`INIT`) or a plain assignment to a local `let` (`ASSIGN`). |
| `ModifyConstant` | `CONSTANT`; synchronously replaces a string, finite number (including `-0`), Boolean or `null` in a value position. |
| `Shadow` / `Unique` | Bind an existing field or method, or add an isolated true private helper. Access to `this.member` from a handler must resolve to one of these declarations. |
| `Overwrite` | Replace an ordinary method body, keeping the signature, decorators and original directives. It cannot overlap other edits of the body. |
| `Accessor` / `Invoker` | Implement an empty public method to read/write a declared field or forward a named rest parameter to an existing method. |

For example, `@ModifyArg({ method: 'emit', at: At('INVOKE', { callee: { receiver: 'this', member: 'send' } }), index: 0 })` on `adjust(value: number) { return value + 1 }` changes the first argument to `this.send`. An empty method `readCount() {}` with `@Accessor({ field: '#count', mode: 'get' })` exposes the actual private field, without changing the field itself.

`Overwrite` requires the same async/static flags and the same simple parameter names in order; it neither rewrites the outer signature nor covers a constructor or accessor. Bridges and `Shadow` resolve explicitly declared fields or methods, not inherited or dynamic members. Writing a TypeScript `readonly` field is rejected. Add bridge types in the consuming project if callers need to type-check against the woven class.

Call selectors distinguish `{ from, name }` (named/default import), `{ function }` (module-level function), `{ global }` (unbound bare name), and `{ receiver: 'this' | 'globalThis', member }`. Optional, computed, direct `eval`, `super` and dynamic calls are not matched. Expression call rewrites reject spread arguments; an independent-call `Inject` can observe a call with spread. Generators and anonymous/class-expression targets are not supported. A derived constructor permits only observational `HEAD` after an initial direct `super()` with no parameter properties; an ordinary constructor also only permits observational `HEAD`.

`Return()` and `Return(value)` are compile-time markers only in a direct `Inject` handler `return` at `HEAD`, `RETURN`, or `TAIL`. The former is for a no-value target; the latter replaces a value. An async target needs an async handler for control returns. A synchronous target cannot use an async handler. Ordinary handler return values do not stop the target. `ctx.args` snapshots actual entry arguments, `ctx.returnValue` is the original value at an explicit return (not awaited), and `ctx.locals` holds independently captured values, never writable bindings.

### Slice, point ID, capture, and runtime globals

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

This selects the first `check()` between `begin()` and `end()`, then separately observes a `return`. Slices are inclusive source ranges, not execution paths; bounds must match uniquely. `ordinal` is applied after range filtering. `require` is a minimum (default `1`), `expect` an exact total per rule; `require: 0` does not excuse malformed bounds, unsafe captures, or edit conflicts. `ctx.pointId` names the selector (one selector can match multiple positions). Each captured `total` must resolve to a definitely initialized binding of the target function. A return observes the value of `total` after evaluating its return expression.

Provide `trace` at **target runtime** and, for standalone TypeScript checks, declare its type. The build does not read or register these runtime values. A name shadowed by the target is a binding error rather than an implicit capture.

The default allowlist for bare handler references is `globalThis`, `undefined`, `NaN`, `Infinity`, `Boolean`, `Number`, `String`, `Object`, `Array`, `Math`, `JSON`, `Promise`, `Symbol`, `Error`, `TypeError`, `console`. List other bare names in `globals` or use an explicit object access such as `globalThis.trace(...)`. Bare calls and global-object method calls keep their own JavaScript receivers.

### Diagnostics and output

Check the result’s Oxc `errors`, and catch load or transformation failures. A `InmixError` (possibly under an Oxc rejection’s `cause`) contains `issues` with stable codes, source locations and, where available, target/related locations, rule and point/slice IDs. Offsets are zero-based, half-open UTF-16 ranges. Matched modules are woven atomically. Supply the plugin before Oxc passes that lower TypeScript, decorators or target syntax. The native Oxc source map describes the target only; generated code has synthetic spans and no Inmix source mapping.

Inmix modules are not executed at load time. Only supported declarations and erasable types are allowed. Live ESM value imports used by handlers are migrated (with relative paths rebased), not resolved by this library. No directory discovery, runtime loader, JSX, CJS, legacy decorators, or Java bytecode/configuration compatibility is provided.

## Development

For runnable Node.js and Web demos, follow `examples/README.md` in the repository. Both demos compare the same program before and after weaving.

```sh
pnpm install --frozen-lockfile
pnpm run fmt:check
pnpm run lint
pnpm test
pnpm run build
pnpm pack --dry-run --json
```

`src/index.ts` is the only published entry. For internal module ownership, see `src/README.md` in the repository. The original specification and the split plan are under `docs/plans/`.
