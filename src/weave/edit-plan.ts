import type { Expression, Node, Statement } from 'oxc-transformer'

import { arrayCopy, block, identifier, variable } from '#src/ast/factory'
import type { BodyFunction } from '#src/ast/syntax'
import {
  EMPTY_COUNT,
  ESTREE_NULL,
  FIRST_INDEX,
  INSERT_ONLY,
  NEXT,
} from '#src/ast/syntax'
import type { Site } from '#src/ast/traversal'
import { replaceAt } from '#src/ast/traversal'
import type { ErrorSite } from '#src/diagnostics'
import { fail } from '#src/diagnostics'

import type { FreshNames, ImportPlan } from './imports.ts'
import type { CallbackPoint, TargetCatalog, TargetFunction } from './targets.ts'

interface ExpressionEdit {
  readonly location: Site
  readonly value: Expression
  readonly error: ErrorSite
}

function conflicting(
  error: ErrorSite,
  prior: ErrorSite,
  message: string,
): never {
  return fail(error, 'CONFLICT', {
    message,
    at: undefined,
    details: {
      related: [
        prior.source,
        ...(() => {
          if (prior.details?.target === undefined) {
            return []
          }
          return [prior.details.target]
        })(),
      ],
    },
  })
}

interface ExpressionPlan {
  readonly add: (edit: ExpressionEdit) => void
  readonly apply: () => void
}

function makeExpressionPlan(): ExpressionPlan {
  const stateUnder = new Map<Node, ErrorSite>()
  const stateEdits = new Map<Node, ExpressionEdit>()
  function add(edit: ExpressionEdit): void {
    const { location, error } = edit
    let found = stateUnder.get(location.node)
    for (
      let loc: Site | undefined = location;
      loc !== undefined && found === undefined;
      loc = loc.up
    ) {
      found = stateEdits.get(loc.node)?.error
    }
    if (found !== undefined) {
      conflicting(
        error,
        found,
        'Two rules claim overlapping expression replacements.',
      )
    }
    for (let loc = location.up; loc !== undefined; loc = loc.up) {
      if (!stateUnder.has(loc.node)) {
        stateUnder.set(loc.node, error)
      }
    }
    stateEdits.set(location.node, edit)
  }
  function apply(): void {
    for (const edit of stateEdits.values()) {
      replaceAt(edit.location, edit.value)
    }
  }
  return { add, apply }
}

interface ModulePlan extends TargetCatalog {
  readonly names: FreshNames
  readonly imports: ImportPlan
  readonly edits: ExpressionPlan
  readonly overwrites: Map<TargetFunction, BodyFunction['body']>
}

function callbackStatements(point: CallbackPoint | undefined): Statement[] {
  if (point === undefined) {
    return []
  }
  return point.callbacks.map((item) => block(item.body))
}

function applyStatementCallbacks(point: CallbackPoint): void {
  const { anchor, returnValue, position } = point
  const body = callbackStatements(point)
  if (anchor.kind === 'RETURN') {
    const original = anchor.node.argument
    if (original !== ESTREE_NULL && returnValue !== undefined) {
      body.unshift(variable('const', returnValue, original))
      anchor.node.argument = identifier(returnValue)
    }
    replaceAt(anchor.site, block([...body, anchor.node]))
  } else if (anchor.kind === 'INVOKE') {
    const { node } = position.site
    if (node.type !== 'ExpressionStatement') {
      throw new Error('Missing original independent call statement')
    }
    replaceAt(position.site, block([...body, node]))
  }
}

function applyFunction(fn: TargetFunction): void {
  for (const point of fn.points.values()) {
    applyStatementCallbacks(point)
  }
  const head = fn.points.get('HEAD')
  const tail = fn.points.get('TAIL')
  const split = head?.position.slot ?? fn.entry
  const prelude = fn.temps.map((name) => variable('let', name))
  if (fn.entryArgs !== undefined) {
    prelude.push(variable('const', fn.entryArgs, arrayCopy('arguments')))
  }
  const original = fn.node.body.body
  fn.node.body.body = [
    ...original.slice(FIRST_INDEX, fn.entry),
    ...prelude,
    ...original.slice(fn.entry, split),
    ...callbackStatements(head),
    ...original.slice(split),
    ...callbackStatements(tail),
  ]
}

function applyPlan(plan: ModulePlan): void {
  plan.edits.apply()
  for (const fn of plan.functions.values()) {
    if (fn.points.size > EMPTY_COUNT || fn.temps.length > EMPTY_COUNT) {
      applyFunction(fn)
    }
  }
  for (const [fn, replacement] of plan.overwrites) {
    fn.node.body.body = [
      ...fn.node.body.body.slice(FIRST_INDEX, fn.entry),
      ...replacement.body,
    ]
  }
  for (const owner of plan.classes.values()) {
    owner.node.body.body.push(...owner.generated)
  }
  const { program } = plan.index
  const imports = program.body.findLastIndex(
    (item) =>
      item.type === 'ImportDeclaration'
      || ((item.type === 'ExportNamedDeclaration'
        || item.type === 'ExportAllDeclaration')
        && item.source !== ESTREE_NULL),
  )
  program.body.splice(imports + NEXT, INSERT_ONLY, ...plan.imports.additions)
}

export { type ModulePlan, applyPlan, conflicting, makeExpressionPlan }
