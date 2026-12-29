import type { Node, Program, Range, SemanticSnapshot } from 'oxc-transformer'

import type { BindingsSnapshot } from '#src/ast/semantics'
import { makeBindingsSnapshot } from '#src/ast/semantics'
import type { NameSpan } from '#src/ast/syntax'
import { ESTREE_NULL, isClass, isFunction } from '#src/ast/syntax'
import type { Site } from '#src/ast/traversal'
import { enclosingFunction, walk } from '#src/ast/traversal'
import type {
  MixinDeclaration,
  Rule,
  Selector,
  SliceSpec,
} from '#src/declarations/model'
import { range } from '#src/diagnostics'
import type { ErrorSite, MixinLocation } from '#src/diagnostics'

type BindingKind = 'param' | 'catch' | 'var' | 'let' | 'const' | 'other'

interface LocalBinding {
  readonly name: NameSpan
  readonly where: Site
  readonly kind: BindingKind
  readonly owner: Node | undefined
  readonly simple: boolean
}

type BindName = (name: NameSpan) => void

function bindPattern(pattern: Node | null | undefined, use: BindName): void {
  if (pattern?.type === 'Identifier') {
    use(pattern)
    return
  }
  if (pattern?.type === 'RestElement') {
    bindPattern(pattern.argument, use)
    return
  }
  if (pattern?.type === 'AssignmentPattern') {
    bindPattern(pattern.left, use)
    return
  }
  if (pattern?.type === 'ArrayPattern') {
    for (const item of pattern.elements) {
      bindPattern(item, use)
    }
    return
  }
  if (pattern?.type === 'ObjectPattern') {
    for (const item of pattern.properties) {
      if (item.type === 'RestElement') {
        bindPattern(item.argument, use)
      } else {
        bindPattern(item.value, use)
      }
    }
    return
  }
  if (pattern?.type === 'TSParameterProperty') {
    bindPattern(pattern.parameter, use)
  }
}

function varScope(node: Node): boolean {
  return (
    node.type === 'Program' || node.type === 'StaticBlock' || isFunction(node)
  )
}

function lexicalScope(node: Node, through?: string): boolean {
  return (
    varScope(node)
    || isClass(node)
    || node.type === 'BlockStatement'
    || node.type === 'CatchClause'
    || (node.type === 'SwitchStatement' && through !== 'discriminant')
    || node.type === 'ForStatement'
    || node.type === 'ForInStatement'
    || node.type === 'ForOfStatement'
    || node.type === 'TSModuleBlock'
  )
}

function scopeFrom(loc: Site, isVar: boolean): Site {
  for (let child = loc; child.up !== undefined; child = child.up) {
    const { up } = child
    if (
      (() => {
        if (isVar) {
          return varScope(up.node)
        }
        return lexicalScope(up.node, child.field)
      })()
    ) {
      return up
    }
  }
  throw new Error('No containing AST scope')
}

interface TargetIndex {
  readonly sites: ReadonlyMap<Node, Site>
  readonly snapshot: BindingsSnapshot
  readonly program: Program
  readonly site: (node: Node) => Site
  readonly lookup: (name: string, position: Site) => LocalBinding | undefined
}

type AddBinding = (
  scope: Site,
  where: Site,
  config: { pattern: Node | null | undefined; kind: BindingKind },
) => void

function indexNonFunction(loc: Site, add: AddBinding): void {
  const { node } = loc
  if (node.type === 'VariableDeclaration') {
    if (node.declare === true) {
      return
    }
    const scope = scopeFrom(loc, node.kind === 'var')
    const kind = ((): 'other' | 'var' | 'let' | 'const' => {
      if (node.kind === 'using' || node.kind === 'await using') {
        return 'other'
      }
      return node.kind
    })()
    for (const item of node.declarations) {
      add(scope, loc, { pattern: item.id, kind })
    }
    return
  }
  if (node.type === 'CatchClause') {
    add(loc, loc, { pattern: node.param, kind: 'catch' })
    return
  }
  if (node.type === 'ImportDeclaration') {
    if (node.importKind !== 'type') {
      for (const item of node.specifiers) {
        if (item.type !== 'ImportSpecifier' || item.importKind !== 'type') {
          add(scopeFrom(loc, false), loc, {
            pattern: item.local,
            kind: 'other',
          })
        }
      }
    }
    return
  }
  if (
    node.type === 'TSEnumDeclaration'
    || node.type === 'TSModuleDeclaration'
  ) {
    if (!node.declare) {
      add(scopeFrom(loc, false), loc, {
        pattern: node.id,
        kind: 'other',
      })
    }
    return
  }
  if (node.type === 'TSImportEqualsDeclaration' && node.importKind !== 'type') {
    add(scopeFrom(loc, false), loc, { pattern: node.id, kind: 'other' })
  }
}

function indexDeclaration(loc: Site, add: AddBinding): void {
  const { node } = loc
  if (isFunction(node)) {
    if (
      node.type === 'FunctionDeclaration'
      && node.declare !== true
      && node.body !== ESTREE_NULL
    ) {
      add(scopeFrom(loc, false), loc, {
        pattern: node.id,
        kind: 'other',
      })
    }
    if (node.type === 'FunctionExpression') {
      add(loc, loc, { pattern: node.id, kind: 'other' })
    }
    for (const param of node.params) {
      if (param.type !== 'Identifier' || param.name !== 'this') {
        add(loc, loc, { pattern: param, kind: 'param' })
      }
    }
  } else if (isClass(node)) {
    if (node.type === 'ClassDeclaration' && node.declare !== true) {
      add(scopeFrom(loc, false), loc, {
        pattern: node.id,
        kind: 'other',
      })
    }
    add(loc, loc, { pattern: node.id, kind: 'other' })
  } else {
    indexNonFunction(loc, add)
  }
}

function makeTargetIndex(
  program: Program,
  semantic: SemanticSnapshot,
): TargetIndex {
  const stateScope = new Map<Node, Map<string, LocalBinding>>()
  const stateSites = new Map<Node, Site>()

  const stateSnapshot = makeBindingsSnapshot(program, semantic)
  function site(node: Node): Site {
    const loc = stateSites.get(node)
    if (loc === undefined) {
      throw new Error('AST location is not in the target index')
    }
    return loc
  }
  function add(
    scope: Site,
    where: Site,
    config: { pattern: Node | null | undefined; kind: BindingKind },
  ): void {
    const { pattern, kind } = config

    let bindings = stateScope.get(scope.node)
    if (bindings === undefined) {
      bindings = new Map<string, LocalBinding>()
      stateScope.set(scope.node, bindings)
    }
    const into = bindings
    const owner = ((): Node | undefined => {
      if (isFunction(scope.node)) {
        return scope.node
      }
      return enclosingFunction(scope)
    })()
    const simple = pattern?.type === 'Identifier'
    bindPattern(pattern, (name) => {
      if (!into.has(name.name) || kind !== 'var') {
        into.set(name.name, { name, where, kind, owner, simple })
      }
    })
  }

  function lookup(name: string, position: Site): LocalBinding | undefined {
    let through: string | undefined = undefined
    for (
      let loc: Site | undefined = position;
      loc !== undefined;
      loc = loc.up
    ) {
      if (lexicalScope(loc.node, through)) {
        const found = stateScope.get(loc.node)?.get(name)
        if (found !== undefined) {
          return found
        }
      }
      through = loc.field
    }
    return undefined
  }
  walk(program, (loc) => {
    stateSites.set(loc.node, loc)
    indexDeclaration(loc, add)
  })
  return {
    sites: stateSites,
    snapshot: stateSnapshot,
    program,
    site,
    lookup,
  }
}

interface Position {
  readonly site: Site
  readonly slot?: number
}

function targetLocation(id: string, node?: Range): MixinLocation {
  if (node === undefined) {
    return { id }
  }
  return { id, range: range(node) }
}

function ruleSite(
  mixin: MixinDeclaration,
  rule: Rule,
  config: {
    target?: Range | undefined
    selection?: Selector | undefined
    slice?: SliceSpec | undefined
  } = {},
): ErrorSite {
  const { target, selection, slice } = config

  return {
    phase: 'weave',
    source: { ...mixin.source, range: rule.position },
    details: {
      rule: rule.tag,
      target: targetLocation(mixin.module, target),
      ...(() => {
        if (selection?.id === undefined) {
          return {}
        }
        return { pointId: selection.id }
      })(),
      ...(() => {
        if (slice?.id === undefined) {
          return {}
        }
        return { sliceId: slice.id }
      })(),
    },
  }
}

export {
  type LocalBinding,
  type Position,
  type TargetIndex,
  makeTargetIndex,
  ruleSite,
  targetLocation,
}
