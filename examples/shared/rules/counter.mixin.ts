import { At, Inject, Mixin, ModifyArg, Return, Shadow } from 'mixin-js'
import type { InjectionContext, ReturnSignal } from 'mixin-js'

@Mixin({ module: 'game/counter.ts', class: 'Counter' })
class CounterMixin {
  @Shadow({ kind: 'field', target: '#count' })
  count!: number

  @Inject({ method: 'tick', at: At('HEAD') })
  beforeTick(ctx: InjectionContext): void | ReturnSignal<number> {
    if (ctx.args[0] === 0) return Return(this.count)
  }

  @ModifyArg({
    method: 'tick',
    at: At('INVOKE', { callee: { receiver: 'this', member: 'add' } }),
    index: 0,
  })
  doubleDelta(delta: number): number {
    return delta * 2
  }
}
