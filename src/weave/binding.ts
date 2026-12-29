import type { Expression, PropertyDefinition, Range } from 'oxc-transformer'

import { call, identifier, markSynthetic, propertyOf } from '#src/ast/factory'
import { SINGLE_ENTRY, fieldMember, spanKey } from '#src/ast/syntax'
import type { BodyFunction } from '#src/ast/syntax'
import type { Site } from '#src/ast/traversal'
import { isReferenceSite, replaceAt, walk } from '#src/ast/traversal'
import type {
  InmixDeclaration,
  PreparedHandler,
  Rule,
} from '#src/declarations/model'
import { fail } from '#src/diagnostics'
import type { ErrorSite } from '#src/diagnostics'

import type { FreshNames, ImportPlan } from './imports.ts'
import { ruleSite, targetLocation } from './target-index.ts'
import type { LocalBinding } from './target-index.ts'
import { memberName, singleMember } from './targets.ts'
import type { TargetCatalog, TargetClass } from './targets.ts'

interface MemberBinding {
  readonly name: string
  readonly readonly: boolean
  readonly original?: Range
}

type MemberBindings = ReadonlyMap<string, MemberBinding>

function memberKey(isStatic: boolean, name: string): string {
  return `${isStatic}:${name}`
}

function readHandler(inmix: InmixDeclaration, rule: Rule): PreparedHandler {
  if (rule.handler === undefined) {
    fail(ruleSite(inmix, rule), 'DECLARATION', {
      message: 'Missing prepared rule handler.',
    })
  }
  return rule.handler
}

type HostLookup = (name: string) => LocalBinding | undefined

function requireGlobal(
  name: string,
  lookup: HostLookup,
  config: { error: ErrorSite; source?: Range | undefined },
): void {
  const { error, source } = config

  const local = lookup(name)
  if (local !== undefined) {
    fail(error, 'BINDING', {
      message: `Runtime reference ${name} would be shadowed in the target.`,
      at: source,
      details: {
        related: [targetLocation(error.details?.target?.id ?? '', local.name)],
      },
    })
  }
}

interface Migration {
  readonly inmix: InmixDeclaration
  readonly rule: Rule
  readonly error: ErrorSite
  readonly lookup: HostLookup
  readonly members: MemberBindings
  readonly imports: ImportPlan
  readonly signal?: string
}

function expandShorthand(site: Site): void {
  let loc = site
  if (loc.up?.node.type === 'AssignmentPattern' && loc.field === 'left') {
    loc = loc.up
  }
  if (loc.up?.node.type === 'Property' && loc.field === 'value') {
    loc.up.node.shorthand = false
  }
}

function migrateAstSite(
  loc: Site,
  handler: PreparedHandler,
  config: { options: Migration; aliases: ReadonlyMap<string, string> },
): void {
  const { options, aliases } = config

  const { node } = loc
  const id = spanKey(node)
  if (node.type === 'Identifier' && isReferenceSite(loc)) {
    const alias = aliases.get(id)
    if (alias !== undefined) {
      expandShorthand(loc)
      replaceAt(loc, identifier(alias))
    }
  } else if (node.type === 'MemberExpression') {
    const use = handler.members.get(id)
    if (use === undefined) {
      return
    }
    const binding = options.members.get(
      memberKey(options.rule.static, use.name),
    )
    if (binding === undefined) {
      fail(options.error, 'BINDING', {
        message: `Unbound receiver member ${use.name}.`,
        at: use.node,
      })
    }
    if (
      (use.write && binding.readonly)
      || (use.delete && binding.name.startsWith('#'))
    ) {
      fail(options.error, 'UNSUPPORTED', {
        message: `Cannot write or delete the selected member ${binding.name}.`,
        at: use.node,
      })
    }
    const renamed = propertyOf(node.object, binding.name)
    renamed.optional = node.optional
    replaceAt(loc, renamed)
  } else if (node.type === 'CallExpression' && handler.signals.has(id)) {
    const { signal } = options
    if (signal === undefined) {
      fail(options.error, 'UNSUPPORTED', {
        message: 'Return support is unavailable at this site.',
        at: node,
      })
    }
    const [value] = node.arguments
    if (value?.type === 'SpreadElement') {
      fail(options.error, 'UNSUPPORTED', {
        message: 'Return payload cannot be lowered at this site.',
        at: node,
      })
    }
    const args: Expression[] = []
    if (value !== undefined) {
      args.push(value)
    }
    replaceAt(loc, call(identifier(signal), args))
  }
}

function migrateHandler(
  handler: PreparedHandler,
  options: Migration,
): BodyFunction {
  for (const [name, position] of handler.globals) {
    requireGlobal(name, options.lookup, {
      error: options.error,
      source: position,
    })
  }
  const aliases = new Map<string, string>()
  for (const [id, imported] of handler.imported) {
    aliases.set(
      id,
      options.imports.alias(imported, options.inmix, options.error),
    )
  }
  const fn = structuredClone(handler.fn)
  walk(
    fn,
    () => {
      // No pre-order action: preserve original spans until after visiting children.
    },
    (loc) => {
      migrateAstSite(loc, handler, { options, aliases })
    },
  )
  markSynthetic(fn)
  return fn
}

function originalField(
  owner: TargetClass,
  name: string,
  config: { isStatic: boolean; error: ErrorSite },
): PropertyDefinition {
  const { isStatic, error } = config

  const found = owner.original.filter(
    (member) =>
      fieldMember(member)
      && member.type === 'PropertyDefinition'
      && member.declare !== true
      && member.static === isStatic
      && memberName(member) === name,
  )
  const [field] = found
  if (
    field === undefined
    || found.length !== SINGLE_ENTRY
    || !fieldMember(field)
  ) {
    return fail(error, 'TARGET', {
      message: `Expected one original ${(() => {
        if (isStatic) {
          return 'static'
        }
        return 'instance'
      })()} field ${name}.`,
    })
  }
  return field
}

function bindClassMembers(
  plan: TargetCatalog & { readonly names: FreshNames },
  inmix: InmixDeclaration,
  owner: TargetClass | undefined,
): MemberBindings {
  const members = new Map<string, MemberBinding>()
  for (const rule of inmix.rules) {
    if (!(rule.tag !== 'Shadow' && rule.tag !== 'Unique')) {
      const error = ruleSite(inmix, rule, { target: owner?.node })
      if (owner === undefined) {
        fail(error, 'TARGET', {
          message: `Missing class ${inmix.target.name} for ${rule.tag}.`,
        })
      }
      const key = memberKey(rule.static, rule.name)
      if (rule.tag === 'Unique') {
        members.set(key, {
          name: `#${plan.names.next('helper')}`,
          readonly: false,
        })
      } else if (rule.kind === 'field') {
        const field = originalField(owner, rule.target, {
          isStatic: rule.static,
          error,
        })
        members.set(key, {
          name: rule.target,
          readonly: field.readonly === true,
          original: field,
        })
      } else {
        const fn = singleMember(plan, owner, {
          key: { name: rule.target, static: rule.static, kind: 'method' },
          error,
        })
        if (fn === undefined) {
          fail(error, 'TARGET', {
            message: `Missing original method ${rule.target} for Shadow.`,
          })
        }
        members.set(key, {
          name: rule.target,
          readonly: false,
          original: fn.node,
        })
      }
    }
  }
  return members
}

export {
  type HostLookup,
  type MemberBindings,
  type Migration,
  bindClassMembers,
  memberKey,
  migrateHandler,
  originalField,
  readHandler,
  requireGlobal,
}
