import type { InjectorRule, MixinDeclaration } from '#src/declarations/model'
import { isInjector } from '#src/declarations/model'
import { checked, fail } from '#src/diagnostics'
import type { MixinIssue } from '#src/diagnostics'

import { bindClassMembers, readHandler } from './binding.ts'
import type { MemberBindings } from './binding.ts'
import { planCallback } from './callbacks.ts'
import { conflicting } from './edit-plan.ts'
import type { ModulePlan } from './edit-plan.ts'
import { planExpression } from './expressions.ts'
import { planMember } from './member-edits.ts'
import { matchCount, selectPoints } from './select.ts'
import { checkFunction, getTargetClass, injectionTarget } from './targets.ts'
import type { TargetClass } from './targets.ts'

function planInjection(
  plan: ModulePlan,
  mixin: MixinDeclaration,
  config: {
    rule: InjectorRule
    owner: TargetClass | undefined
    members: MemberBindings
  },
): void {
  const { rule, owner, members } = config

  const fn = injectionTarget(plan, mixin, { rule, owner })
  if (fn === undefined) {
    matchCount(mixin, rule, { count: 0, target: owner?.node })
    return
  }
  const selected = selectPoints({ index: plan.index, fn, rule, mixin })
  const [first] = selected
  if (first === undefined) {
    return
  }
  if (fn.overwrite !== undefined) {
    conflicting(
      first.error,
      fn.overwrite,
      'Injection overlaps a planned Overwrite.',
    )
  }
  checkFunction(fn, plan.index.snapshot, first.error)
  const handler = readHandler(mixin, rule)
  if (handler.fn.generator) {
    fail(first.error, 'UNSUPPORTED', {
      message: 'Generator handlers are not supported.',
    })
  }
  for (const point of selected) {
    if (rule.tag === 'Inject') {
      planCallback(plan, fn, { selected: point, handler, mixin, rule, members })
    } else {
      planExpression(plan, fn, {
        selected: point,
        prepared: handler,
        mixin,
        rule,
        members,
      })
    }
  }
  fn.injection ??= first.error
}

function planMixin(
  plan: ModulePlan,
  mixin: MixinDeclaration,
  issues: MixinIssue[],
): void {
  const owner = ((): TargetClass | undefined => {
    if (mixin.target.kind === 'class') {
      return getTargetClass(plan, mixin)
    }
    return undefined
  })()
  const members = bindClassMembers(plan, mixin, owner)
  for (const rule of mixin.rules) {
    checked(issues, () => {
      if (isInjector(rule)) {
        planInjection(plan, mixin, { rule, owner, members })
      } else {
        planMember(plan, mixin, { rule, owner, members })
      }
    })
  }
}

export { planMixin }
