import {
  assign,
  call,
  expressionStatement,
  identifier,
  markSynthetic,
  newMethod,
  propertyOf,
  returnNode,
  self,
  spread,
} from '#src/ast/factory'
import type { MemberRule, MixinDeclaration } from '#src/declarations/model'
import { fail } from '#src/diagnostics'
import type { ErrorSite } from '#src/diagnostics'

import {
  memberKey,
  migrateHandler,
  originalField,
  readHandler,
} from './binding.ts'
import type { HostLookup, MemberBindings } from './binding.ts'
import type { ModulePlan } from './edit-plan.ts'
import { conflicting } from './edit-plan.ts'
import { ruleSite, targetLocation } from './target-index.ts'
import { checkFunction, memberName, singleMember } from './targets.ts'
import type { TargetClass } from './targets.ts'

function checkNewBridge(
  owner: TargetClass,
  rule: MemberRule,
  site: ErrorSite,
): void {
  for (const item of [...owner.original, ...owner.generated]) {
    if (!(!('static' in item) || item.static !== rule.static)) {
      const name = memberName(item, true)
      if (name === rule.name) {
        fail(site, 'CONFLICT', {
          message: `Bridge ${rule.name} already exists.`,
          at: undefined,
          details: {
            related: [targetLocation(site.details?.target?.id ?? '', item)],
          },
        })
      }
      if ('computed' in item && item.computed && name === undefined) {
        fail(site, 'UNSUPPORTED', {
          message: `Cannot prove the new bridge ${rule.name} does not collide with an unknown computed member.`,
        })
      }
    }
  }
}

function planBridge(
  plan: ModulePlan,
  mixin: MixinDeclaration,
  config: {
    rule:
      | Extract<MemberRule, { tag: 'Accessor' }>
      | (MemberRule & { tag: 'Invoker' })
    owner: TargetClass
    error: ErrorSite
  },
): void {
  const { rule, owner, error } = config

  checkNewBridge(owner, rule, error)
  const fn = structuredClone(readHandler(mixin, rule).fn)
  const [param] = fn.params
  if (rule.tag === 'Accessor') {
    const { field, mode } = rule
    const original = originalField(owner, field, {
      isStatic: rule.static,
      error,
    })
    const access = propertyOf(self(), field)
    if (mode === 'get') {
      fn.body.body = [returnNode(access)]
    } else {
      if (original.readonly === true) {
        fail(error, 'UNSUPPORTED', {
          message: `Field ${field} is readonly.`,
          at: undefined,
          details: {
            target: targetLocation(mixin.module, original),
          },
        })
      }
      if (param?.type !== 'Identifier') {
        throw new Error('Missing accessor parameter')
      }
      fn.body.body = [
        expressionStatement(assign(access, identifier(param.name))),
      ]
    }
  } else {
    const target = singleMember(plan, owner, { key: rule.method, error })
    if (target === undefined) {
      fail(error, 'TARGET', {
        message: `Missing target method ${rule.method.name} for Invoker.`,
      })
    }
    if (target.node.generator) {
      fail(error, 'UNSUPPORTED', {
        message: 'Invokers cannot forward to a generator method.',
      })
    }
    if (param?.type !== 'RestElement' || param.argument.type !== 'Identifier') {
      throw new Error('Missing invoker rest parameter')
    }
    const targetCall = propertyOf(self(), rule.method.name)
    const forwarded = spread(identifier(param.argument.name))
    fn.body.body = [returnNode(call(targetCall, [forwarded]))]
  }
  markSynthetic(fn)
  owner.generated.push(newMethod(rule.name, rule.static, fn))
}

function planOverwrite(
  plan: ModulePlan,
  mixin: MixinDeclaration,
  config: {
    rule: MemberRule & { tag: 'Overwrite' }
    owner: TargetClass
    members: MemberBindings
    error: ErrorSite
  },
): void {
  const { rule, owner, members, error } = config

  const fn = singleMember(plan, owner, { key: rule.method, error })
  if (fn === undefined) {
    fail(error, 'TARGET', {
      message: `Missing method ${rule.method.name} for Overwrite.`,
    })
  }
  const prior = fn.overwrite ?? fn.injection
  if (prior !== undefined) {
    conflicting(
      error,
      prior,
      'Overwrite cannot share a target body with another overwrite or injection.',
    )
  }
  const handler = readHandler(mixin, rule)
  checkFunction(fn, plan.index.snapshot, error)
  const { params } = fn.node
  if (
    handler.fn.async !== fn.node.async
    || handler.fn.generator
    || handler.fn.params.length !== params.length
    || !params.every((param, index) => {
      const other = handler.fn.params[index]
      return (
        param.type === 'Identifier'
        && other?.type === 'Identifier'
        && other.name === param.name
      )
    })
  ) {
    fail(error, 'UNSUPPORTED', {
      message:
        'Overwrite requires identical simple parameters and matching async flags.',
    })
  }
  const where = plan.index.site(fn.node)
  const lookup: HostLookup = (name) => {
    const found = plan.index.lookup(name, where)
    if (
      found?.kind === 'var'
      && found.owner === fn.node
      && where.up !== undefined
    ) {
      return plan.index.lookup(name, where.up)
    }
    return found
  }
  const replacement = migrateHandler(handler, {
    mixin,
    rule,
    members,
    error,
    lookup,
    imports: plan.imports,
  })
  fn.overwrite = error
  plan.overwrites.set(fn, replacement.body)
}

function planMember(
  plan: ModulePlan,
  mixin: MixinDeclaration,
  config: {
    rule: MemberRule
    owner: TargetClass | undefined
    members: MemberBindings
  },
): void {
  const { rule, owner, members } = config

  if (rule.tag === 'Shadow') {
    return
  }
  const error = ruleSite(mixin, rule, { target: owner?.node })
  if (owner === undefined) {
    return fail(error, 'TARGET', {
      message: `Missing class ${mixin.target.name} for ${rule.tag}.`,
    })
  }
  switch (rule.tag) {
    case 'Overwrite': {
      planOverwrite(plan, mixin, {
        rule: { ...rule, tag: 'Overwrite' },
        owner,
        members,
        error,
      })
      return
    }
    case 'Accessor': {
      planBridge(plan, mixin, { rule, owner, error })
      return
    }
    case 'Invoker': {
      planBridge(plan, mixin, {
        rule: { ...rule, tag: 'Invoker' },
        owner,
        error,
      })
      return
    }
    case 'Unique': {
      const binding = members.get(memberKey(rule.static, rule.name))
      if (binding === undefined) {
        return fail(error, 'BINDING', {
          message: 'Missing Unique private binding.',
        })
      }
      const handler = readHandler(mixin, rule)
      if (handler.fn.generator) {
        return fail(error, 'UNSUPPORTED', {
          message: 'Unique does not support generators.',
        })
      }
      const lookup: HostLookup = (name) =>
        plan.index.lookup(name, plan.index.site(owner.node))
      const migrated = migrateHandler(handler, {
        mixin,
        rule,
        members,
        error,
        lookup,
        imports: plan.imports,
      })
      owner.generated.push(newMethod(binding.name, rule.static, migrated))
      return undefined
    }
    default: {
      throw new TypeError('Unexpected normalized rule or point kind')
    }
  }
}

export { planMember }
