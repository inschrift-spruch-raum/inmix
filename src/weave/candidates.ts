import type { CallExpression, Expression } from 'oxc-transformer'

import { isDirectEval } from '#src/ast/semantics'
import {
  ESTREE_NULL,
  isFunction,
  literalValue,
  namedKey,
  runtimeExpression,
} from '#src/ast/syntax'
import type { BodyFunction } from '#src/ast/syntax'
import type { Site } from '#src/ast/traversal'
import { skipParens } from '#src/ast/traversal'
import type { Selector } from '#src/declarations/model'
import type { CalleeSelector } from '#src/markers'

import type { TargetIndex } from './target-index.ts'
import type { Anchor, TargetFunction } from './targets.ts'

function matchesReceiver(
  callee: Expression,
  selector: Extract<CalleeSelector, { readonly receiver: string }>,
  { index, loc }: { index: TargetIndex; loc: Site },
): boolean {
  if (
    callee.type !== 'MemberExpression'
    || callee.computed
    || callee.optional
    || namedKey(callee.property) !== selector.member
  ) {
    return false
  }
  const receiver = runtimeExpression(callee.object)
  if (selector.receiver === 'this') {
    return receiver.type === 'ThisExpression'
  }
  return (
    receiver.type === 'Identifier'
    && receiver.name === 'globalThis'
    && index.lookup(receiver.name, loc) === undefined
  )
}

function matchingCallee(
  node: CallExpression,
  selector: CalleeSelector,
  config: { index: TargetIndex; loc: Site },
): boolean {
  const { index, loc } = config

  const callee = runtimeExpression(node.callee)
  const bindings = index.snapshot
  if (node.optional) {
    return false
  }
  if ('receiver' in selector) {
    return matchesReceiver(callee, selector, config)
  }
  if (callee.type !== 'Identifier' || isDirectEval(node, bindings)) {
    return false
  }
  if ('from' in selector) {
    const imported = bindings.imported(callee)
    return (
      imported !== undefined
      && imported.kind !== 'namespace'
      && imported.name === selector.name
      && imported.declaration.source.value === selector.from
    )
  }
  const binding = index.lookup(callee.name, loc)
  if ('global' in selector) {
    return callee.name === selector.global && binding === undefined
  }
  const symbol = bindings.symbol(callee)
  return (
    callee.name === selector.function
    && binding?.where.node.type === 'FunctionDeclaration'
    && binding.owner === undefined
    && symbol?.range.start === binding.name.start
  )
}

interface LocalSearch {
  readonly fn: BodyFunction
  readonly index: TargetIndex
}

function localInitializer(
  loc: Site,
  name: string,
  { fn, index }: LocalSearch,
): Anchor | undefined {
  const { node } = loc
  if (
    node.type !== 'VariableDeclarator'
    || node.id.type !== 'Identifier'
    || node.id.name !== name
    || node.init === ESTREE_NULL
  ) {
    return undefined
  }
  const binding = index.lookup(name, loc)
  if (
    binding?.owner !== fn
    || (binding.kind !== 'let' && binding.kind !== 'const')
    || binding.name.start !== node.id.start
  ) {
    return undefined
  }
  return {
    kind: 'LOCAL',
    node: node.init,
    binding,
    offset: node.init.start,
    site: index.site(node.init),
  }
}

function localAssignment(
  loc: Site,
  name: string,
  { fn, index }: LocalSearch,
): Anchor | undefined {
  const { node } = loc
  if (
    node.type !== 'AssignmentExpression'
    || node.operator !== '='
    || node.left.type !== 'Identifier'
    || node.left.name !== name
  ) {
    return undefined
  }
  const binding = index.lookup(name, loc)
  const symbol = index.snapshot.symbol(node.left)
  if (
    binding?.owner !== fn
    || binding.kind !== 'let'
    || !binding.simple
    || symbol?.range.start !== binding.name.start
  ) {
    return undefined
  }
  return {
    kind: 'LOCAL',
    node: node.right,
    binding,
    offset: node.right.start,
    site: index.site(node.right),
  }
}

function localCandidate(
  loc: Site,
  point: Extract<Selector, { kind: 'LOCAL' }>,
  config: LocalSearch,
): Anchor | undefined {
  if (point.write === 'INIT') {
    return localInitializer(loc, point.name, config)
  }
  return localAssignment(loc, point.name, config)
}

function constantValuePosition(loc: Site): boolean {
  for (let item: Site | undefined = loc; item !== undefined; item = item.up) {
    const parent = item.up?.node
    if (parent === undefined || isFunction(parent)) {
      break
    }
    if (
      item.field === 'key'
      || (item.field === 'property' && parent.type === 'MemberExpression')
    ) {
      return false
    }
    if (
      parent.type === 'ExpressionStatement'
      && typeof parent.directive === 'string'
    ) {
      return false
    }
  }
  const outer = skipParens(loc).up?.node
  return !(
    outer?.type === 'UnaryExpression'
    && outer.operator === '-'
    && literalValue(outer) !== undefined
  )
}

function candidates(
  fn: TargetFunction,
  point: Selector,
  index: TargetIndex,
): Anchor[] {
  if (point.kind === 'HEAD' || point.kind === 'TAIL') {
    return [
      {
        kind: point.kind,
        offset: (() => {
          if (point.kind === 'HEAD') {
            return -Infinity
          }
          return Infinity
        })(),
        site: fn.bodySite,
      },
    ]
  }
  const found: Anchor[] = []
  for (const loc of fn.nodes) {
    const { node } = loc
    if (point.kind === 'RETURN' && node.type === 'ReturnStatement') {
      found.push({ kind: 'RETURN', node, offset: node.start, site: loc })
    }
    if (
      point.kind === 'INVOKE'
      && node.type === 'CallExpression'
      && matchingCallee(node, point.callee, { index, loc })
    ) {
      found.push({ kind: 'INVOKE', node, offset: node.start, site: loc })
    }
    if (point.kind === 'LOCAL') {
      const candidate = localCandidate(loc, point, { fn: fn.node, index })
      if (candidate !== undefined) {
        found.push(candidate)
      }
    }
    if (
      point.kind === 'CONSTANT'
      && (node.type === 'Literal' || node.type === 'UnaryExpression')
      && Object.is(literalValue(node), point.value)
      && constantValuePosition(loc)
    ) {
      found.push({ kind: 'CONSTANT', node, offset: node.start, site: loc })
    }
  }
  return found.toSorted((left, right) => left.offset - right.offset)
}

export { candidates }
