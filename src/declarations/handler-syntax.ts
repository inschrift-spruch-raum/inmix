import type { Node } from 'oxc-transformer'

import { isDirectEval } from '#src/ast/semantics'
import type { BindingsSnapshot } from '#src/ast/semantics'
import { SINGLE_ENTRY, isClass, runtimeExpression } from '#src/ast/syntax'
import type { BodyFunction } from '#src/ast/syntax'
import {
  enclosingFunction,
  skipParens,
  usesHandlerReceiver,
} from '#src/ast/traversal'
import type { Site } from '#src/ast/traversal'
import type { DeclarationReporter } from '#src/diagnostics'

import type { MixinDeclaration, Rule, Signal } from './model.ts'

function directSignal(
  reader: DeclarationReporter,
  rule: Rule,
  config: { fn: BodyFunction; site: Site },
): Signal {
  const { fn, site } = config

  const readIdentifier = skipParens(site)
  const invocation = readIdentifier.up
  if (
    rule.tag !== 'Inject'
    || invocation?.node.type !== 'CallExpression'
    || readIdentifier.field !== 'callee'
    || invocation.node.optional
    || invocation.node.arguments.length > SINGLE_ENTRY
  ) {
    return reader.bad(
      'Return must be called directly in a return of the Inject handler.',
      site.node,
    )
  }
  const direct = skipParens(invocation)
  if (
    direct.up?.node.type !== 'ReturnStatement'
    || enclosingFunction(direct.up) !== fn
  ) {
    return reader.bad(
      'Return cannot escape the direct Inject handler return.',
      site.node,
    )
  }
  const [value] = invocation.node.arguments
  if (value?.type === 'SpreadElement') {
    return reader.bad('Return does not accept spread.', value)
  }
  return { node: invocation.node, value }
}

function targetPatternChild(node: Node, field: string | undefined): boolean {
  if (node.type === 'AssignmentPattern') {
    return field === 'left'
  }
  if (node.type === 'Property') {
    return field === 'value'
  }
  const containers: readonly Node['type'][] = [
    'RestElement',
    'ArrayPattern',
    'ObjectPattern',
    'ParenthesizedExpression',
    'TSNonNullExpression',
    'TSAsExpression',
    'TSTypeAssertion',
  ]
  return containers.includes(node.type)
}

function isWritePosition(site: Site): { write: boolean; delete: boolean } {
  for (let current = site; current.up !== undefined; current = current.up) {
    const {
      field,
      up: { node },
    } = current
    if (node.type === 'UnaryExpression') {
      const deletes = node.operator === 'delete'
      return { write: deletes, delete: deletes }
    }
    if (node.type === 'UpdateExpression') {
      return { write: true, delete: false }
    }
    if (
      node.type === 'ForInStatement'
      || node.type === 'ForOfStatement'
      || node.type === 'AssignmentExpression'
    ) {
      return { write: field === 'left', delete: false }
    }
    if (!targetPatternChild(node, field)) {
      return { write: false, delete: false }
    }
  }
  return { write: false, delete: false }
}

function nestedPrivate(name: string, site: Site, root: Node): boolean {
  for (
    let loc = site.up;
    loc !== undefined && loc.node !== root;
    loc = loc.up
  ) {
    if (
      isClass(loc.node)
      && loc.node.body.body.some(
        (member) =>
          'key' in member
          && member.key.type === 'PrivateIdentifier'
          && member.key.name === name,
      )
    ) {
      return true
    }
  }
  return false
}

const UNSUPPORTED_HANDLER_NODES = new Set<Node['type']>([
  'TSEnumDeclaration',
  'TSModuleDeclaration',
  'TSImportEqualsDeclaration',
  'TSParameterProperty',
  'ImportExpression',
  'Decorator',
])

function validateHandlerSyntax(
  reader: DeclarationReporter,
  mixin: MixinDeclaration,
  config: { fn: BodyFunction; site: Site; bindings: BindingsSnapshot },
): void {
  const { fn, site, bindings } = config

  const { node, up, field } = site
  if (UNSUPPORTED_HANDLER_NODES.has(node.type)) {
    reader.bad(`Unsupported handler syntax ${node.type}.`, node)
  }
  if (node.type === 'MetaProperty') {
    if (node.meta.name === 'import' || usesHandlerReceiver(site, fn)) {
      reader.bad(
        'The handler cannot use import.meta or its outer new.target.',
        node,
      )
    }
    return
  }
  if (node.type === 'Super') {
    if (usesHandlerReceiver(site, fn)) {
      reader.bad('The handler cannot use outer super.', node)
    }
    return
  }
  if (node.type === 'ThisExpression') {
    if (mixin.target.kind === 'function' && usesHandlerReceiver(site, fn)) {
      reader.bad('A function-target handler has no receiver.', node)
    }
    return
  }
  if (node.type === 'CallExpression') {
    if (isDirectEval(node, bindings)) {
      reader.bad('Direct eval cannot be migrated.', node)
    }
    return
  }
  if (node.type === 'PrivateIdentifier') {
    if (nestedPrivate(node.name, site, fn)) {
      return
    }
    const parent = up?.node
    if (
      parent?.type !== 'MemberExpression'
      || field !== 'property'
      || runtimeExpression(parent.object).type !== 'ThisExpression'
      || !usesHandlerReceiver(site, fn)
    ) {
      reader.bad(
        'A private Mixin name may only be used on the handler receiver.',
        node,
      )
    }
  }
}

export { directSignal, isWritePosition, validateHandlerSyntax }
