import type {
  ArrowFunctionExpression,
  CallExpression,
  Expression,
  IdentifierReference,
  Statement,
} from 'oxc-transformer'
import { createNode } from 'oxc-transformer'

import {
  arrayNode,
  arrow,
  assign,
  block,
  builtin,
  call,
  compare,
  freeze,
  handlerLiteral,
  identifier,
  ifStatement,
  indexOfValue,
  numberNode,
  objectNode,
  propertyOf,
  returnNode,
  stringNode,
  variable,
  voidZero,
} from '#src/ast/factory'
import type { BodyFunction } from '#src/ast/syntax'
import { namedKey, runtimeExpression } from '#src/ast/syntax'
import type { Site } from '#src/ast/traversal'
import type {
  InjectorRule,
  InmixDeclaration,
  PreparedHandler,
} from '#src/declarations/model'
import { fail } from '#src/diagnostics'
import type { ErrorSite } from '#src/diagnostics'

import { migrateHandler, requireGlobal } from './binding.ts'
import type { HostLookup, MemberBindings, Migration } from './binding.ts'
import type { ModulePlan } from './edit-plan.ts'
import type { FreshNames } from './imports.ts'
import type { Anchor, Selected, TargetFunction } from './targets.ts'

type CallAnchor = Extract<Anchor, { kind: 'INVOKE' }>

function unspreadArguments(
  node: CallExpression,
  error: ErrorSite,
): Expression[] {
  return node.arguments.map((arg) => {
    if (arg.type === 'SpreadElement') {
      return fail(error, 'UNSUPPORTED', {
        message: 'This call rewrite cannot use spread arguments.',
      })
    }
    return arg
  })
}

function expressionEdit(
  plan: ModulePlan,
  location: Site,
  config: { value: Expression; error: ErrorSite },
): void {
  const { value, error } = config

  plan.edits.add({ location, value, error })
}

interface CallBindings {
  readonly receiver: string
  readonly callee: string
  readonly args: string
}

function checkArgumentResult(
  value: IdentifierReference,
  count: number,
): Statement {
  const isArray = builtin('Array', 'isArray', [value])
  const wrongType = createNode('UnaryExpression', {
    operator: '!',
    argument: isArray,
    prefix: true,
  })
  const wrongCount = compare(
    '!==',
    propertyOf(value, 'length'),
    numberNode(count),
  )
  const invalid = createNode('LogicalExpression', {
    operator: '||',
    left: wrongType,
    right: wrongCount,
  })
  const message = stringNode(
    'ModifyArgs must return an array of the original length.',
  )
  const argument = createNode('NewExpression', {
    callee: identifier('TypeError'),
    arguments: [message],
  })
  const bad = createNode('ThrowStatement', { argument })
  return ifStatement(invalid, bad)
}

function modifiedArgumentsBody(
  names: FreshNames,
  handler: ArrowFunctionExpression,
  config: { bindings: CallBindings; args: Expression[] },
): Statement[] {
  const output = names.next('modified')
  const { bindings, args } = config
  const input = freeze(identifier(bindings.args))
  const replaced = call(handler, [input])
  const elements = args.map((_argument, index) =>
    indexOfValue(identifier(output), index),
  )
  const forwarded = arrayNode(elements)
  const invocation = builtin('Reflect', 'apply', [
    identifier(bindings.callee),
    identifier(bindings.receiver),
    forwarded,
  ])
  return [
    variable('const', output, replaced),
    checkArgumentResult(identifier(output), args.length),
    returnNode(invocation),
  ]
}

function redirectBody(
  handler: ArrowFunctionExpression,
  bindings: CallBindings,
): Statement[] {
  const context = objectNode([
    ['receiver', identifier(bindings.receiver)],
    ['callee', identifier(bindings.callee)],
    ['args', identifier(bindings.args)],
  ])
  const invocation = call(handler, [context])
  return [returnNode(invocation)]
}

function callWrapperBody(
  names: FreshNames,
  handler: BodyFunction,
  config: { bindings: CallBindings; args: Expression[]; redirect: boolean },
): Statement[] {
  const action = handlerLiteral(handler)
  if (config.redirect) {
    return redirectBody(action, config.bindings)
  }
  return modifiedArgumentsBody(names, action, config)
}

function callWrapper(
  plan: ModulePlan,
  handler: BodyFunction,
  config: {
    args: Expression[]
    receiver: Expression
    callee: Expression
    redirect: boolean
  },
): Expression {
  const { args, receiver, callee, redirect } = config
  const bindings = {
    receiver: plan.names.next('receiver'),
    callee: plan.names.next('callee'),
    args: plan.names.next('arguments'),
  }
  const body = callWrapperBody(plan.names, handler, {
    args,
    bindings,
    redirect,
  })
  const params = Object.values(bindings).map((name) => identifier(name))
  const wrapper = arrow(params, block(body))
  return call(wrapper, [receiver, callee, arrayNode(args)])
}

function planWholeCall(
  plan: ModulePlan,
  fn: TargetFunction,
  config: {
    anchor: CallAnchor
    args: Expression[]
    handler: BodyFunction
    options: Migration
  },
): void {
  const { anchor, args, handler, options } = config

  const redirect = options.rule.tag === 'Redirect'
  if (!redirect) {
    for (const name of ['Array', 'Object', 'Reflect', 'TypeError']) {
      requireGlobal(name, options.lookup, { error: options.error })
    }
  }
  const callee = runtimeExpression(anchor.node.callee)
  if (callee.type !== 'MemberExpression') {
    expressionEdit(plan, anchor.site, {
      value: callWrapper(plan, handler, {
        args,
        receiver: voidZero(),
        callee: anchor.node.callee,
        redirect,
      }),
      error: options.error,
    })
    return
  }
  const member = namedKey(callee.property)
  if (callee.computed || member === undefined) {
    fail(options.error, 'UNSUPPORTED', {
      message: 'Expected a direct member call.',
    })
  }
  const receiver = plan.names.next('recv')
  fn.temps.push(receiver)
  // Keep the original receiver and arguments in the target's execution body, including await.
  const save = assign(identifier(receiver), callee.object)
  const invoke = callWrapper(plan, handler, {
    args,
    receiver: identifier(receiver),
    callee: propertyOf(identifier(receiver), member),
    redirect,
  })
  expressionEdit(plan, anchor.site, {
    value: createNode('SequenceExpression', { expressions: [save, invoke] }),
    error: options.error,
  })
}

function planExpression(
  plan: ModulePlan,
  fn: TargetFunction,
  config: {
    selected: Selected
    prepared: PreparedHandler
    inmix: InmixDeclaration
    rule: InjectorRule
    members: MemberBindings
  },
): void {
  const { selected, prepared, inmix, rule, members } = config

  const { anchor, error } = selected
  if (prepared.fn.async || fn.method?.kind === 'constructor') {
    fail(error, 'UNSUPPORTED', {
      message:
        'Expression rules need a synchronous handler and a non-constructor target.',
    })
  }
  const lookup: HostLookup = (name) => plan.index.lookup(name, anchor.site)
  const options = { inmix, rule, members, imports: plan.imports, lookup, error }
  const handler = migrateHandler(prepared, options)
  if (anchor.kind === 'LOCAL' || anchor.kind === 'CONSTANT') {
    expressionEdit(plan, anchor.site, {
      value: call(handlerLiteral(handler), [anchor.node]),
      error,
    })
    return
  }
  if (anchor.kind !== 'INVOKE') {
    return fail(error, 'UNSUPPORTED', {
      message: 'Expected an expression injection point.',
    })
  }
  const args = unspreadArguments(anchor.node, error)
  if (rule.tag === 'ModifyArg') {
    const argument = ((): Expression | undefined => {
      if (rule.index === undefined) {
        return undefined
      }
      return args[rule.index]
    })()
    if (argument === undefined) {
      return fail(error, 'UNSUPPORTED', {
        message: `No original argument at index ${rule.index}.`,
      })
    }
    expressionEdit(plan, plan.index.site(argument), {
      value: call(handlerLiteral(handler), [argument]),
      error,
    })
  } else {
    planWholeCall(plan, fn, { anchor, args, handler, options })
  }
}

export { planExpression }
