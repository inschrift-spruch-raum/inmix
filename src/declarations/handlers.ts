import type { Node, Range } from 'oxc-transformer'

import type { BindingsSnapshot, ValueImport } from '#src/ast/semantics'
import { namedKey, runtimeExpression, spanKey } from '#src/ast/syntax'
import type { BodyFunction } from '#src/ast/syntax'
import { isReferenceSite, usesHandlerReceiver, walk } from '#src/ast/traversal'
import type { Site } from '#src/ast/traversal'
import { fail, makeDeclarationReporter, range } from '#src/diagnostics'
import type { DeclarationReporter, ErrorSite } from '#src/diagnostics'
import { MARKER_MODULE } from '#src/markers'

import {
  directSignal,
  isWritePosition,
  validateHandlerSyntax,
} from './handler-syntax.ts'
import { normalMethod } from './members.ts'
import type {
  MemberUse,
  MixinDeclaration,
  PreparedHandler,
  Rule,
  Signal,
} from './model.ts'

const DEFAULT_GLOBALS = new Set([
  'globalThis',
  'undefined',
  'NaN',
  'Infinity',
  'Boolean',
  'Number',
  'String',
  'Object',
  'Array',
  'Math',
  'JSON',
  'Promise',
  'Symbol',
  'Error',
  'TypeError',
  'console',
])

function prepareReference(site: Site, ctx: HandlerScan): void {
  const { node } = site
  if (
    node.type !== 'Identifier'
    || !isReferenceSite(site)
    || ctx.bindings.reference(node) === undefined
  ) {
    return
  }
  const { rule, fn, reader, bindings, mixin, output } = ctx
  const marker = bindings.marker(node)
  if (marker === 'Return') {
    const signal = directSignal(reader, rule, { fn, site })
    output.signals.set(spanKey(signal.node), signal)
    return
  }
  const symbol = bindings.symbol(node)
  if (symbol === undefined && node.name === 'arguments') {
    if (usesHandlerReceiver(site, fn)) {
      reader.bad(
        'The handler cannot read its outer arguments; use the injected context.',
        node,
      )
    }
    return
  }
  if (
    symbol !== undefined
    && symbol.range.start >= fn.start
    && symbol.range.end <= fn.end
  ) {
    return
  }
  const imported = bindings.imported(node)
  if (
    imported !== undefined
    && imported.declaration.source.value !== MARKER_MODULE
  ) {
    output.imported.set(spanKey(node), imported)
    return
  }
  if (marker !== undefined) {
    reader.bad(`Marker ${marker} is not a runtime value.`, node)
  }
  if (
    symbol !== undefined
    || (!DEFAULT_GLOBALS.has(node.name) && !mixin.globals.has(node.name))
  ) {
    fail(ctx.site, 'BINDING', {
      message: `Undeclared runtime reference ${node.name}.`,
      at: node,
    })
  }
  output.globals.set(node.name, range(node))
}

interface HandlerScan {
  readonly site: ErrorSite
  readonly reader: DeclarationReporter
  readonly fn: BodyFunction
  readonly mixin: MixinDeclaration
  readonly rule: Rule
  readonly bindings: BindingsSnapshot
  readonly output: {
    imported: Map<string, ValueImport>
    globals: Map<string, Range>
    members: Map<string, MemberUse>
    signals: Map<string, Signal>
  }
}

function scanHandlerSite(loc: Site, ctx: HandlerScan): void {
  const { node } = loc
  validateHandlerSyntax(ctx.reader, ctx.mixin, {
    fn: ctx.fn,
    site: loc,
    bindings: ctx.bindings,
  })
  prepareReference(loc, ctx)
  if (
    node.type !== 'MemberExpression'
    || runtimeExpression(node.object).type !== 'ThisExpression'
    || !usesHandlerReceiver(loc, ctx.fn)
  ) {
    return
  }
  const name = ((): string | undefined => {
    if (node.computed) {
      return undefined
    }
    return namedKey(node.property)
  })()
  if (name === undefined) {
    return ctx.reader.bad(
      'Computed access on the Mixin receiver is not supported.',
      node,
    )
  }
  const member = ctx.mixin.rules.find(
    (candidate) =>
      candidate.name === name
      && candidate.static === ctx.rule.static
      && (candidate.tag === 'Shadow' || candidate.tag === 'Unique'),
  )
  if (member === undefined) {
    return fail(ctx.site, 'BINDING', {
      message: `Receiver member ${name} must be declared as a same-staticness Shadow or Unique.`,
      at: node,
    })
  }
  ctx.output.members.set(spanKey(node), { node, name, ...isWritePosition(loc) })
}

function scanHandler(
  mixin: MixinDeclaration,
  rule: Rule,
  config: { member: Node; bindings: BindingsSnapshot },
): PreparedHandler {
  const { member, bindings } = config

  const site: ErrorSite = {
    source: { ...mixin.source, range: rule.position },
    phase: 'load',
    details: { rule: rule.tag },
  }
  const reader = makeDeclarationReporter(site)
  const fn = normalMethod(reader, member)
  const output: HandlerScan['output'] = {
    imported: new Map(),
    globals: new Map(),
    members: new Map(),
    signals: new Map(),
  }
  const ctx = { site, reader, fn, mixin, rule, bindings, output }
  walk(fn, (loc) => {
    scanHandlerSite(loc, ctx)
  })
  return { fn, ...output }
}

export { scanHandler }
