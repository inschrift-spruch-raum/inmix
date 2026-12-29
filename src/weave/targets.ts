import type {
  CallExpression,
  Class,
  Expression,
  MethodDefinition,
  Node,
  Statement,
} from 'oxc-transformer'

import { isDirectEval } from '#src/ast/semantics'
import type { BindingsSnapshot } from '#src/ast/semantics'
import type { BodyFunction, ClassMember } from '#src/ast/syntax'
import {
  SINGLE_ENTRY,
  declaration,
  directiveCount,
  hasBody,
  hasFunctionBody,
  isClass,
  isFunction,
  isTypeDeclaration,
  namedKey,
} from '#src/ast/syntax'
import type { Site } from '#src/ast/traversal'
import { visitSite, walk } from '#src/ast/traversal'
import type {
  InjectorRule,
  InmixDeclaration,
  MethodKey,
  PreparedHandler,
  Selector,
} from '#src/declarations/model'
import type { ErrorSite, InmixLocation } from '#src/diagnostics'
import { fail } from '#src/diagnostics'

import type { LocalBinding, Position, TargetIndex } from './target-index.ts'
import { ruleSite, targetLocation } from './target-index.ts'

interface TargetClass {
  readonly node: Class
  readonly original: readonly ClassMember[]
  readonly generated: MethodDefinition[]
}

interface TargetFunction {
  readonly node: BodyFunction
  readonly owner: TargetClass | undefined
  readonly method: MethodDefinition | undefined
  readonly bodySite: Site
  readonly nodes: readonly Site[]
  readonly entry: number
  readonly temps: string[]
  readonly points: Map<Node | 'HEAD' | 'TAIL', CallbackPoint>
  entryArgs?: string
  overwrite?: ErrorSite
  injection?: ErrorSite
}

interface CallbackPoint {
  readonly anchor: Anchor
  readonly callbacks: Callback[]
  readonly position: Position
  readonly returnValue: string | undefined
}

interface Callback {
  readonly handler: PreparedHandler
  readonly locals: ReadonlyMap<string, string>
  readonly pointId: string | undefined
  readonly body: Statement[]
}

function runtimeSite({ node, field }: Site): boolean {
  return (
    !isFunction(node)
    && !isClass(node)
    && !isTypeDeclaration(node)
    && node.type !== 'Decorator'
    && field !== 'typeAnnotation'
    && field !== 'typeArguments'
    && field !== 'typeParameters'
    && field !== 'implements'
    && field !== 'returnType'
  )
}

function targetFunction(
  node: BodyFunction,
  index: TargetIndex,
  config: {
    owner?: TargetClass | undefined
    method?: MethodDefinition | undefined
  } = {},
): TargetFunction {
  const { owner, method } = config

  const bodySite = index.site(node.body)
  const nodes: Site[] = []
  visitSite(bodySite, (loc) => {
    if (!runtimeSite(loc)) {
      return false
    }
    nodes.push(loc)
    return true
  })
  return {
    node,
    owner,
    method,
    bodySite,
    nodes,
    entry: directiveCount(node.body),
    temps: [],
    points: new Map(),
  }
}

function memberName(
  member: ClassMember,
  includeComputed = false,
): string | undefined {
  if (!('key' in member)) {
    return undefined
  }
  if (member.computed) {
    if (includeComputed && member.key.type === 'Literal') {
      return namedKey(member.key)
    }
    return undefined
  }
  const name = namedKey(member.key)
  if (
    name?.startsWith('#') === true
    && member.key.type !== 'PrivateIdentifier'
  ) {
    return undefined
  }
  return name
}

function offersMethod(
  member: ClassMember,
  key: MethodKey,
): member is MethodDefinition & { value: BodyFunction } {
  return (
    hasBody(member)
    && !member.computed
    && member.static === key.static
    && member.kind === key.kind
    && memberName(member) === key.name
  )
}

function moduleFunctions(index: TargetIndex, name: string): BodyFunction[] {
  return index.program.body
    .map(declaration)
    .filter(
      (node): node is BodyFunction =>
        node?.type === 'FunctionDeclaration'
        && node.id?.name === name
        && hasFunctionBody(node)
        && node.declare !== true,
    )
}

function moduleClasses(index: TargetIndex, name: string): Class[] {
  return index.program.body
    .map(declaration)
    .filter(
      (node): node is Class =>
        node?.type === 'ClassDeclaration'
        && node.id?.name === name
        && node.declare !== true,
    )
}

type ReturnNode = Extract<Statement, { type: 'ReturnStatement' }>

type Anchor = { readonly site: Site; readonly offset: number } & (
  | { readonly kind: 'HEAD' | 'TAIL' }
  | { readonly kind: 'RETURN'; readonly node: ReturnNode }
  | { readonly kind: 'INVOKE'; readonly node: CallExpression }
  | {
      readonly kind: 'LOCAL'
      readonly node: Expression
      readonly binding: LocalBinding
    }
  | { readonly kind: 'CONSTANT'; readonly node: Expression }
)

interface Selected {
  readonly selector: Selector
  readonly anchor: Anchor
  readonly error: ErrorSite
}

function planFunction(
  plan: TargetCatalog,
  node: BodyFunction,
  config: {
    owner?: TargetClass | undefined
    method?: MethodDefinition | undefined
  } = {},
): TargetFunction {
  const { owner, method } = config

  let fn = plan.functions.get(node.body)
  if (fn === undefined) {
    fn = targetFunction(node, plan.index, { owner, method })
    plan.functions.set(node.body, fn)
  }
  return fn
}

function getTargetClass(
  plan: TargetCatalog,
  inmix: InmixDeclaration,
): TargetClass | undefined {
  const classes = moduleClasses(plan.index, inmix.target.name)
  const [node] = classes
  if (classes.length > SINGLE_ENTRY) {
    fail(
      {
        phase: 'weave',
        source: inmix.source,
        ...(():
          | { details?: never }
          | { details: { target: InmixLocation } } => {
          if (node === undefined) {
            return {}
          }
          return { details: { target: targetLocation(inmix.module, node) } }
        })(),
      },
      'TARGET',
      { message: `More than one target class named ${inmix.target.name}.` },
    )
  }
  if (node === undefined) {
    return undefined
  }
  let owner = plan.classes.get(node)
  if (owner === undefined) {
    owner = { node, original: [...node.body.body], generated: [] }
    plan.classes.set(node, owner)
  }
  return owner
}

function singleMember(
  plan: TargetCatalog,
  owner: TargetClass,
  config: { key: MethodKey; error: ErrorSite },
): TargetFunction | undefined {
  const { key, error } = config

  const matches = owner.original.filter((member) => offersMethod(member, key))
  const [member] = matches
  if (matches.length > SINGLE_ENTRY) {
    fail(error, 'TARGET', {
      message: `Ambiguous target method ${key.name}.`,
      at: undefined,
      details: {
        related: matches.map((item) =>
          targetLocation(error.details?.target?.id ?? '', item),
        ),
      },
    })
  }
  if (member === undefined) {
    return undefined
  }
  return planFunction(plan, member.value, { owner, method: member })
}

function injectionTarget(
  plan: TargetCatalog,
  inmix: InmixDeclaration,
  config: { rule: InjectorRule; owner: TargetClass | undefined },
): TargetFunction | undefined {
  const { rule, owner } = config

  const error = ruleSite(inmix, rule, { target: owner?.node })
  if (inmix.target.kind === 'class') {
    if (owner === undefined || rule.method === undefined) {
      return undefined
    }
    return singleMember(plan, owner, { key: rule.method, error })
  }
  const matches = moduleFunctions(plan.index, inmix.target.name)
  if (matches.length > SINGLE_ENTRY) {
    fail(error, 'TARGET', {
      message: `Ambiguous target function ${inmix.target.name}.`,
      at: undefined,
      details: {
        related: matches.map((item) => targetLocation(inmix.module, item)),
      },
    })
  }
  const [node] = matches
  if (node === undefined) {
    return undefined
  }
  return planFunction(plan, node)
}

function checkFunction(
  fn: TargetFunction,
  snapshot: BindingsSnapshot,
  error: ErrorSite,
): void {
  if (fn.node.generator) {
    fail(error, 'UNSUPPORTED', {
      message: 'Generator targets are not supported.',
    })
  }
  walk(fn.node, ({ node }) => {
    if (isDirectEval(node, snapshot)) {
      fail(error, 'UNSUPPORTED', {
        message: 'Target function contains direct eval.',
        at: undefined,
        details: {
          target: targetLocation(error.details?.target?.id ?? '', node),
        },
      })
    }
  })
}

interface TargetCatalog {
  readonly index: TargetIndex
  readonly functions: Map<Node, TargetFunction>
  readonly classes: Map<Class, TargetClass>
}

export {
  type Anchor,
  type CallbackPoint,
  type Selected,
  type TargetCatalog,
  type TargetClass,
  type TargetFunction,
  checkFunction,
  getTargetClass,
  injectionTarget,
  memberName,
  singleMember,
}
