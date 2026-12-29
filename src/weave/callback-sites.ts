import type { Expression, Node, TSType } from 'oxc-transformer'

import type { BodyFunction } from '#src/ast/syntax'
import {
  EMPTY_COUNT,
  ESTREE_NULL,
  FIRST_INDEX,
  NEXT,
  SINGLE_ENTRY,
  exists,
  literalValue,
  runtimeExpression,
  unparen,
} from '#src/ast/syntax'
import type { Site } from '#src/ast/traversal'
import { usesHandlerReceiver, walk } from '#src/ast/traversal'
import type {
  InjectorRule,
  PreparedHandler,
  Signal,
} from '#src/declarations/model'
import type { ErrorSite, MixinLocation } from '#src/diagnostics'
import { fail } from '#src/diagnostics'
import type { ConstantValue } from '#src/markers'

import type { FreshNames } from './imports.ts'
import type { LocalBinding, Position, TargetIndex } from './target-index.ts'
import { targetLocation } from './target-index.ts'
import type {
  Anchor,
  CallbackPoint,
  Selected,
  TargetFunction,
} from './targets.ts'

function childIn(loc: Site, ancestor: Node): Site | undefined {
  for (let part: Site | undefined = loc; part !== undefined; part = part.up) {
    if (part.up?.node === ancestor) {
      return part
    }
  }
  return undefined
}

function initialized(binding: LocalBinding, position: Position): boolean {
  const { where, kind } = binding
  if (kind === 'param' || kind === 'var') {
    return true
  }
  if (kind === 'catch') {
    return childIn(position.site, where.node)?.field === 'body'
  }
  if (kind !== 'let' && kind !== 'const') {
    return false
  }
  const parent = where.up?.node
  if (parent === undefined) {
    return false
  }
  if (where.field === 'left' || where.field === 'init') {
    return childIn(position.site, parent)?.field === 'body'
  }
  if (where.index === undefined) {
    return false
  }
  // A switch branch may be entered without running an earlier case's declaration.
  if (position.site.node === parent && position.slot !== undefined) {
    return position.slot > where.index
  }
  const part = childIn(position.site, parent)
  return (
    part?.field === where.field
    && part?.index !== undefined
    && part.index > where.index
  )
}

function capturedLocals(
  index: TargetIndex,
  fn: BodyFunction,
  config: { rule: InjectorRule; position: Position; site: ErrorSite },
): ReadonlyMap<string, string> {
  const { rule, position, site } = config

  for (const [alias, name] of rule.locals) {
    const candidate = index.lookup(name, position.site)
    if (candidate?.owner !== fn || !initialized(candidate, position)) {
      fail(site, 'BINDING', {
        message: `Cannot capture ${name} as ${alias}: the target binding is not a definitely initialized local here.`,
        at: undefined,
        details: {
          capture: name,
          ...((): { related?: never } | { related: MixinLocation[] } => {
            if (candidate === undefined) {
              return {}
            }
            return {
              related: [
                targetLocation(site.details?.target?.id ?? '', candidate.name),
              ],
            }
          })(),
        },
      })
    }
  }
  return rule.locals
}

function headPosition(fn: TargetFunction, error: ErrorSite): Position {
  if (fn.method?.kind !== 'constructor' || !exists(fn.owner?.node.superClass)) {
    return { site: fn.bodySite, slot: fn.entry }
  }
  const first = fn.node.body.body[fn.entry]
  const originalCall = ((): Expression | undefined => {
    if (first?.type === 'ExpressionStatement') {
      return unparen(first.expression)
    }
    return undefined
  })()
  let superCalls = 0
  walk(fn.node, (loc) => {
    if (
      loc.node.type === 'CallExpression'
      && loc.node.callee.type === 'Super'
      && usesHandlerReceiver(loc, fn.node)
    ) {
      superCalls += NEXT
    }
  })
  if (
    originalCall?.type !== 'CallExpression'
    || originalCall.callee.type !== 'Super'
    || superCalls !== SINGLE_ENTRY
    || fn.node.params.some((param) => param.type === 'TSParameterProperty')
  ) {
    fail(error, 'UNSUPPORTED', {
      message:
        'A derived constructor requires one direct initial super() statement and no parameter properties.',
    })
  }
  return { site: fn.bodySite, slot: fn.entry + NEXT }
}

function standaloneCall(anchor: Anchor): Site | undefined {
  if (anchor.kind !== 'INVOKE') {
    return undefined
  }
  let loc = anchor.site
  while (
    loc.field === 'expression'
    && loc.up !== undefined
    && (loc.up.node.type === 'ParenthesizedExpression'
      || loc.up.node.type === 'TSAsExpression'
      || loc.up.node.type === 'TSNonNullExpression'
      || loc.up.node.type === 'TSSatisfiesExpression'
      || loc.up.node.type === 'TSTypeAssertion')
  ) {
    loc = loc.up
  }
  if (
    loc.up?.node.type === 'ExpressionStatement'
    && loc.field === 'expression'
  ) {
    return loc.up
  }
  return undefined
}

function callbackPosition(fn: TargetFunction, selected: Selected): Position {
  const { anchor, error } = selected
  if (anchor.kind === 'HEAD') {
    return headPosition(fn, error)
  }
  if (anchor.kind === 'TAIL') {
    return { site: fn.bodySite, slot: fn.node.body.body.length }
  }
  if (anchor.kind === 'RETURN') {
    return { site: anchor.site }
  }
  if (anchor.kind === 'INVOKE') {
    const statement = standaloneCall(anchor)
    if (statement === undefined) {
      return fail(error, 'UNSUPPORTED', {
        message: 'Inject can only observe an independent call statement.',
      })
    }
    return { site: statement }
  }
  return fail(error, 'UNSUPPORTED', {
    message: 'This is not a callback injection point.',
  })
}

function targetReturnType(fn: BodyFunction): TSType | undefined {
  const annotation = fn.returnType?.typeAnnotation
  if (
    fn.async
    && annotation?.type === 'TSTypeReference'
    && annotation.typeName.type === 'Identifier'
    && annotation.typeName.name === 'Promise'
    && annotation.typeArguments?.params.length === SINGLE_ENTRY
  ) {
    return annotation.typeArguments.params[FIRST_INDEX]
  }
  return annotation
}

type TargetType = NonNullable<ReturnType<typeof targetReturnType>>

function allowsLiteral(type: TargetType, value: ConstantValue): boolean {
  if (type.type === 'TSNumberKeyword') {
    return typeof value === 'number'
  }
  if (type.type === 'TSStringKeyword') {
    return typeof value === 'string'
  }
  if (type.type === 'TSBooleanKeyword') {
    return typeof value === 'boolean'
  }
  if (type.type === 'TSNullKeyword') {
    return value === ESTREE_NULL
  }
  if (
    type.type === 'TSUndefinedKeyword'
    || type.type === 'TSVoidKeyword'
    || type.type === 'TSBigIntKeyword'
    || type.type === 'TSSymbolKeyword'
    || type.type === 'TSObjectKeyword'
    || type.type === 'TSNeverKeyword'
  ) {
    return false
  }
  if (type.type === 'TSUnionType') {
    return type.types.some((item) => allowsLiteral(item, value))
  }
  if (type.type === 'TSLiteralType') {
    const expected = literalValue(type.literal)
    return expected === undefined || Object.is(expected, value)
  }
  return true
}

function voidReturnTarget(
  fn: TargetFunction,
  type: TSType | undefined,
): boolean {
  return (
    fn.method?.kind === 'set'
    || type?.type === 'TSVoidKeyword'
    || type?.type === 'TSUndefinedKeyword'
    || (type === undefined
      && !fn.nodes.some(
        ({ node }) =>
          node.type === 'ReturnStatement' && node.argument !== ESTREE_NULL,
      ))
  )
}

function validateSignalPayload(
  signal: Signal,
  error: ErrorSite,
  { type, voidTarget }: { type: TSType | undefined; voidTarget: boolean },
): void {
  if (voidTarget !== (signal.value === undefined)) {
    fail(error, 'UNSUPPORTED', {
      message: (():
        | 'This target requires Return() with no payload.'
        | 'This target requires Return(value).' => {
        if (voidTarget) {
          return 'This target requires Return() with no payload.'
        }
        return 'This target requires Return(value).'
      })(),
      at: signal.node,
    })
  }
  if (type !== undefined && signal.value !== undefined) {
    const value = literalValue(runtimeExpression(signal.value))
    if (value !== undefined && !allowsLiteral(type, value)) {
      fail(error, 'UNSUPPORTED', {
        message: 'Return payload contradicts the target return annotation.',
        at: signal.value,
      })
    }
  }
}

function validateSignals(
  fn: TargetFunction,
  selected: Selected,
  handler: PreparedHandler,
): void {
  if (handler.signals.size === EMPTY_COUNT) {
    return
  }
  const { error, anchor } = selected
  const type = targetReturnType(fn.node)
  const voidTarget = voidReturnTarget(fn, type)
  for (const signal of handler.signals.values()) {
    if (
      anchor.kind === 'INVOKE'
      || fn.method?.kind === 'constructor'
      || type?.type === 'TSNeverKeyword'
      || (fn.node.async && !handler.fn.async)
    ) {
      fail(error, 'UNSUPPORTED', {
        message:
          'This target or injection point does not permit a Return signal.',
        at: signal.node,
      })
    }
    validateSignalPayload(signal, error, { type, voidTarget })
  }
}

function callbackPoint(
  names: FreshNames,
  fn: TargetFunction,
  selected: Selected,
): CallbackPoint {
  const { anchor } = selected
  let key: Node | 'HEAD' | 'TAIL' = anchor.site.node
  if (anchor.kind === 'HEAD' || anchor.kind === 'TAIL') {
    key = anchor.kind
  }
  const already = fn.points.get(key)
  if (already !== undefined) {
    return already
  }
  const point = {
    anchor,
    position: callbackPosition(fn, selected),
    callbacks: [],
    returnValue: ((): string | undefined => {
      if (anchor.kind === 'RETURN' && anchor.node.argument !== ESTREE_NULL) {
        return names.next('original')
      }
      return undefined
    })(),
  }
  fn.points.set(key, point)
  return point
}

export { callbackPoint, capturedLocals, validateSignals }
