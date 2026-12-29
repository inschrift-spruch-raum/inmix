import type {
  ArrowFunctionExpression,
  AwaitExpression,
  CallExpression,
  Expression,
  NullLiteral,
  Statement,
} from 'oxc-transformer'
import { createNode } from 'oxc-transformer'

import {
  arrayCopy,
  arrow,
  assign,
  block,
  call,
  compare,
  expressionStatement,
  freeze,
  handlerLiteral,
  identifier,
  ifStatement,
  objectNode,
  propertyOf,
  returnNode,
  stringNode,
  variable,
  voidZero,
} from '#src/ast/factory'
import { EMPTY_COUNT, ESTREE_NULL } from '#src/ast/syntax'
import type {
  InjectorRule,
  InmixDeclaration,
  PreparedHandler,
} from '#src/declarations/model'
import { fail } from '#src/diagnostics'

import type { HostLookup, MemberBindings, Migration } from './binding.ts'
import { migrateHandler, requireGlobal } from './binding.ts'
import {
  callbackPoint,
  capturedLocals,
  validateSignals,
} from './callback-sites.ts'
import type { ModulePlan } from './edit-plan.ts'
import type { FreshNames } from './imports.ts'
import type { CallbackPoint, Selected, TargetFunction } from './targets.ts'

/**
 * Create a separate identity for each executed Return, including inside
 * finally.
 */
function signalRecorder(
  value: string,
  active: string,
  item: string,
): ArrowFunctionExpression {
  const noPrototype: NullLiteral = {
    type: 'Literal',
    start: 0,
    end: 0,
    value: ESTREE_NULL,
    raw: ESTREE_NULL,
  }
  const record = objectNode([
    ['__proto__', noPrototype],
    ['value', identifier(value)],
    ['previous', identifier(active)],
  ])
  const update = assign(identifier(active), identifier(item))
  const declare = variable('const', item, record)
  const statements = block([
    declare,
    expressionStatement(update),
    returnNode(identifier(item)),
  ])
  return arrow([identifier(value)], statements)
}

function readSignal(
  active: string,
  cursor: string,
  outcome: string,
): Statement {
  const start = variable('let', cursor, identifier(active))
  const step = propertyOf(identifier(cursor), 'previous')
  const advance = assign(identifier(cursor), step)
  const unfinished = compare('!==', identifier(cursor), voidZero())
  const matched = compare('===', identifier(cursor), identifier(outcome))
  const payload = propertyOf(identifier(cursor), 'value')
  const returned = ifStatement(matched, returnNode(payload))
  return createNode('ForStatement', {
    init: start,
    test: unfinished,
    update: advance,
    body: block([returned]),
  })
}

function finishCallback(
  names: FreshNames,
  signal: string,
  outcome: Expression,
): Statement[] {
  const active = names.next('signals')
  const value = names.next('value')
  const item = names.next('carrier')
  const outcomeName = names.next('result')
  const cursor = names.next('cursor')
  const register = signalRecorder(value, active, item)
  return [
    variable('let', active),
    variable('const', signal, register),
    variable('const', outcomeName, outcome),
    readSignal(active, cursor, outcomeName),
  ]
}

function nameOrVoid(name: string | undefined): Expression {
  if (name === undefined) {
    return voidZero()
  }
  return identifier(name)
}

function stringOrVoid(value: string | undefined): Expression {
  if (value === undefined) {
    return voidZero()
  }
  return stringNode(value)
}

function callbackContext(
  args: string,
  point: CallbackPoint,
  context: { pointId: string | undefined; locals: ReadonlyMap<string, string> },
): CallExpression {
  const argArray = arrayCopy(args)
  const captured = objectNode(
    [...context.locals].map(([alias, name]) => [alias, identifier(name)]),
  )
  const ctx = objectNode([
    ['args', freeze(argArray)],
    ['returnValue', nameOrVoid(point.returnValue)],
    ['pointId', stringOrVoid(context.pointId)],
    ['locals', freeze(captured)],
  ])
  return freeze(ctx)
}

function callbackBody(
  plan: ModulePlan,
  point: CallbackPoint,
  config: {
    handler: PreparedHandler
    options: Migration
    args: string
    locals: ReadonlyMap<string, string>
    pointId: string | undefined
  },
): Statement[] {
  const { handler, options, args, locals, pointId } = config

  const ctx = callbackContext(args, point, { pointId, locals })
  const signal = ((): string | undefined => {
    if (handler.signals.size > EMPTY_COUNT) {
      return plan.names.next('signal')
    }
    return undefined
  })()
  const migrated = migrateHandler(
    handler,
    ((): Migration => {
      if (signal === undefined) {
        return options
      }
      return { ...options, signal }
    })(),
  )
  const invoke = call(handlerLiteral(migrated), [ctx])
  const outcome = (():
    | CallExpression
    | (AwaitExpression & { type: 'AwaitExpression' }) => {
    if (handler.fn.async) {
      return createNode('AwaitExpression', { argument: invoke })
    }
    return invoke
  })()
  if (signal === undefined) {
    return [expressionStatement(outcome)]
  }
  return finishCallback(plan.names, signal, outcome)
}

function planCallback(
  plan: ModulePlan,
  fn: TargetFunction,
  config: {
    selected: Selected
    handler: PreparedHandler
    inmix: InmixDeclaration
    rule: InjectorRule
    members: MemberBindings
  },
): void {
  const { selected, handler, inmix, rule, members } = config

  const { anchor, selector, error } = selected
  if (fn.method?.kind === 'constructor' && anchor.kind !== 'HEAD') {
    fail(error, 'UNSUPPORTED', {
      message: 'Only HEAD observation is supported on constructors.',
    })
  }
  if (handler.fn.async && !fn.node.async) {
    fail(error, 'UNSUPPORTED', {
      message: 'An async handler requires an async target.',
    })
  }
  validateSignals(fn, selected, handler)
  const point = callbackPoint(plan.names, fn, selected)
  const locals = capturedLocals(plan.index, fn.node, {
    rule,
    position: point.position,
    site: error,
  })
  const lookup: HostLookup = (name) =>
    plan.index.lookup(name, point.position.site)
  requireGlobal('Object', lookup, { error })
  const args = fn.entryArgs ?? plan.names.next('args')
  fn.entryArgs = args
  const body = callbackBody(plan, point, {
    handler,
    options: { inmix, rule, error, lookup, members, imports: plan.imports },
    args,
    locals,
    pointId: selector.id,
  })
  point.callbacks.push({ handler, locals, pointId: selector.id, body })
}

export { planCallback }
