import { oxc_transform_typescript, transform } from 'oxc-transformer'
import { describe, expect, it } from 'vitest'

import { createInmixPlugin, loadInmixes } from '#src/index'

const TEST_TIMEOUT = 10_000

async function testReturnsFromATargetMethod(): Promise<void> {
  expect.hasAssertions()
  const loaded = await loadInmixes([
    {
      id: 'rules/counter.inmix.ts',
      code: `
      import { Inmix, Inject, At, Shadow, Return as finish } from 'inmix'
      import type { InjectionContext, ReturnSignal } from 'inmix'
      @Inmix({ module: 'game/counter.js', class: 'Counter' })
      class CounterInmix {
        @Shadow({ target: '#count', kind: 'field' })
        count!: number
        @Inject({ method: 'tick', at: At('HEAD') })
        beforeTick(ctx: InjectionContext): void | ReturnSignal<number> {
          if (ctx.args[0] === 0) return finish(this.count)
        }
      }
    `,
    },
  ])
  const transformed = await transform(
    'game/counter.js',
    `
    class Counter {
      #count = 5
      tick(delta) { return this.#count + delta + 1 }
    }
    export const results = [new Counter().tick(0), new Counter().tick(2)]
  `,
    { sourceType: 'module', plugins: [createInmixPlugin(loaded)] },
  )
  expect(transformed.errors).toStrictEqual([])
  expect(loaded.targetModules).toStrictEqual(['game/counter.js'])
  const output: unknown = await import(
    `data:text/javascript,${encodeURIComponent(transformed.code)}`
  )
  const cancelledValue = 5
  const unchangedValue = 8
  expect(output).toMatchObject({ results: [cancelledValue, unchangedValue] })
}

async function testRewritesArgumentsThroughTheShortcut(): Promise<void> {
  expect.hasAssertions()
  const plugin = await createInmixPlugin({
    sources: [
      {
        id: 'rules/engine.ts',
        code: `
    import { At, Inmix, ModifyArgs } from 'inmix'
    @Inmix({ module: 'game/engine.ts', class: 'Engine' })
    class EngineInmix {
      @ModifyArgs({ method: 'run', at: At('INVOKE', { callee: { receiver: 'this', member: 'send' } }) })
      adjust(args: readonly number[]) { return args.map((value) => value + 1) }
    }
  `,
      },
    ],
  })
  const transformed = await transform(
    'game/engine.ts',
    `
    const order: string[] = []
    function arg(label: string, value: number) { order.push(label); return value }
    class Engine {
      base = 3
      get send() {
        order.push('lookup')
        return function (this: Engine, a: number, b: number) {
          order.push('receiver:' + this.base)
          return this.base + a * 10 + b
        }
      }
      run() { return this.send(arg('a', 1), arg('b', 2)) }
    }
    export const result = new Engine().run()
    export { order }
  `,
    { sourceType: 'module', plugins: [plugin, oxc_transform_typescript()] },
  )
  expect(transformed.errors).toStrictEqual([])
  const output: unknown = await import(
    `data:text/javascript,${encodeURIComponent(transformed.code)}`
  )
  expect(output).toMatchObject({
    result: 26,
    order: ['lookup', 'a', 'b', 'receiver:3'],
  })
}

describe('inmix', () => {
  it(
    'weaves a typed return signal and a private field binding into a JavaScript method',
    { timeout: TEST_TIMEOUT },
    testReturnsFromATargetMethod,
  )

  it(
    'modifies arguments in order without losing the original receiver',
    { timeout: TEST_TIMEOUT },
    testRewritesArgumentsThroughTheShortcut,
  )
})
