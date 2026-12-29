import type { InjectorRule, InmixDeclaration } from '#src/declarations/model'
import { isInjector } from '#src/declarations/model'
import { checked, fail } from '#src/diagnostics'
import type { InmixIssue } from '#src/diagnostics'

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
  inmix: InmixDeclaration,
  config: {
    rule: InjectorRule
    owner: TargetClass | undefined
    members: MemberBindings
  },
): void {
  const { rule, owner, members } = config

  const fn = injectionTarget(plan, inmix, { rule, owner })
  if (fn === undefined) {
    matchCount(inmix, rule, { count: 0, target: owner?.node })
    return
  }
  const selected = selectPoints({ index: plan.index, fn, rule, inmix })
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
  const handler = readHandler(inmix, rule)
  if (handler.fn.generator) {
    fail(first.error, 'UNSUPPORTED', {
      message: 'Generator handlers are not supported.',
    })
  }
  for (const point of selected) {
    if (rule.tag === 'Inject') {
      planCallback(plan, fn, { selected: point, handler, inmix, rule, members })
    } else {
      planExpression(plan, fn, {
        selected: point,
        prepared: handler,
        inmix,
        rule,
        members,
      })
    }
  }
  fn.injection ??= first.error
}

function planInmix(
  plan: ModulePlan,
  inmix: InmixDeclaration,
  issues: InmixIssue[],
): void {
  const owner = ((): TargetClass | undefined => {
    if (inmix.target.kind === 'class') {
      return getTargetClass(plan, inmix)
    }
    return undefined
  })()
  const members = bindClassMembers(plan, inmix, owner)
  for (const rule of inmix.rules) {
    checked(issues, () => {
      if (isInjector(rule)) {
        planInjection(plan, inmix, { rule, owner, members })
      } else {
        planMember(plan, inmix, { rule, owner, members })
      }
    })
  }
}

export { planInmix }
