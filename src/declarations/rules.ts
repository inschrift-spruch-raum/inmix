import type { Expression, Node, Range } from 'oxc-transformer'

import {
  EMPTY_COUNT,
  FIRST_INDEX,
  SINGLE_ENTRY,
  fieldMember,
  methodMember,
  namedKey,
  unparen,
} from '#src/ast/syntax'
import type { ClassMember } from '#src/ast/syntax'
import { range } from '#src/diagnostics'

import { decodeBridge, decodeShadow, normalMethod } from './members.ts'
import type {
  InjectorName,
  InjectorRule,
  MethodKey,
  MixinDeclaration,
  Rule,
  RuleBase,
  Selector,
  SliceSpec,
} from './model.ts'
import { INJECTION_POINTS, INJECTORS, named } from './model.ts'
import type { DeclarationReader, DslValue } from './values.ts'

function validateInjectTarget(
  reader: DeclarationReader,
  base: RuleBase,
  config: { target: MixinDeclaration['target']; method: MethodKey | undefined },
): void {
  const { target, method } = config

  if (target.kind === 'function') {
    if (method !== undefined || !base.static) {
      reader.bad(
        'Function-target injectors must be static and omit method.',
        base.position,
      )
    }
  } else if (method?.static !== base.static) {
    reader.bad(
      'Class-target injectors must select a method with the same staticness.',
      base.position,
    )
  }
}

function decodeSelectors(
  reader: DeclarationReader,
  kind: InjectorName,
  config: {
    input: DslValue
    slices: ReadonlyMap<string | undefined, SliceSpec>
    at: Range
  },
): Selector[] {
  const { input, slices, at } = config

  if (input === undefined) {
    return reader.bad('Missing injector at.', at)
  }
  const items = ((): Expression[] => {
    if (unparen(input).type === 'ArrayExpression') {
      return reader.array(input, 'at')
    }
    return [input]
  })()
  if (items.length === EMPTY_COUNT) {
    return reader.bad('An at array cannot be empty.', input)
  }
  const ids = new Set<string>()
  return items.map((item) => {
    const point = reader.point(item)
    if (!INJECTION_POINTS[kind].includes(point.kind)) {
      return reader.bad(`${kind} does not support ${point.kind}.`, item)
    }
    if (point.id !== undefined) {
      if (ids.has(point.id)) {
        return reader.bad(`Duplicate point ID ${point.id}.`, item)
      }
      ids.add(point.id)
    }
    if (point.slice !== undefined && !slices.has(point.slice)) {
      return reader.bad(`Unknown slice ${point.slice}.`, item)
    }
    return point
  })
}

function decodeInjector(
  reader: DeclarationReader,
  tag: InjectorName,
  config: {
    base: RuleBase
    target: MixinDeclaration['target']
    arg: DslValue
    slices: ReadonlyMap<string | undefined, SliceSpec>
  },
): InjectorRule {
  const { base, target, arg, slices } = config

  const keys = ['method', 'at', 'require', 'expect']
  if (tag === 'ModifyArg') {
    keys.push('index')
  }
  if (tag === 'Inject') {
    keys.push('locals')
  }
  const options = reader.options(arg, keys)
  const method = ((): MethodKey | undefined => {
    if (options.has('method')) {
      return reader.method(options.get('method'))
    }
    return undefined
  })()
  validateInjectTarget(reader, base, { target, method })
  const require =
    reader.integer(options.get('require'), 'require') ?? SINGLE_ENTRY
  const expect = reader.integer(options.get('expect'), 'expect')
  if (expect !== undefined && expect < require) {
    return reader.bad(
      'expect cannot be less than require.',
      options.get('expect'),
    )
  }
  const index = reader.integer(options.get('index'), 'index')
  if (tag === 'ModifyArg' && index === undefined) {
    return reader.bad('ModifyArg requires an argument index.', base.position)
  }
  const locals = new Map<string, string>()
  if (options.has('locals')) {
    for (const [alias, value] of reader.options(options.get('locals'))) {
      locals.set(alias, reader.identifier(value, 'capture binding'))
    }
  }
  const selectors = decodeSelectors(reader, tag, {
    input: options.get('at'),
    slices,
    at: base.position,
  })
  return {
    ...base,
    tag,
    method,
    selectors,
    slices,
    require,
    expect,
    index,
    locals,
  }
}

function readRuleDecorators(
  reader: DeclarationReader,
  member: ClassMember & {
    readonly decorators: readonly { readonly expression: Expression }[]
  },
): {
  tag: string
  arg: DslValue
  markerPosition: Range
  slices: ReadonlyMap<string | undefined, SliceSpec>
} {
  const slices = new Map<string | undefined, SliceSpec>()
  const decorators = member.decorators.map((decorator) =>
    reader.marker(decorator.expression),
  )
  const rules = decorators.filter((decorator) => decorator.name !== 'Slice')
  const [behavior] = rules
  if (behavior === undefined || rules.length !== SINGLE_ENTRY) {
    return reader.bad(
      'Each Mixin member needs exactly one behavior decorator.',
      member,
    )
  }
  const { name: tag, args } = behavior
  if (
    args.length
    !== (() => {
      if (tag === 'Unique') {
        return EMPTY_COUNT
      }
      return SINGLE_ENTRY
    })()
  ) {
    return reader.bad(
      `${tag} has the wrong number of arguments.`,
      behavior.node,
    )
  }
  for (const decorator of decorators) {
    if (decorator.name === 'Slice') {
      if (!named(tag, INJECTORS) || decorator.args.length !== SINGLE_ENTRY) {
        return reader.bad(
          'Slice must decorate an injector and take one options object.',
          decorator.node,
        )
      }
      const slice = reader.slice(decorator.args[FIRST_INDEX], decorator.node)
      if (slices.has(slice.id)) {
        return reader.bad('Duplicate named or default slice.', decorator.node)
      }
      slices.set(slice.id, slice)
    }
  }
  return { tag, arg: args[FIRST_INDEX], slices, markerPosition: behavior.node }
}

function decodeRule(
  reader: DeclarationReader,
  member: Node,
  target: MixinDeclaration['target'],
): Rule {
  if ((!methodMember(member) && !fieldMember(member)) || member.computed) {
    return reader.bad('Expected a non-computed Mixin rule member.', member)
  }
  const name = namedKey(member.key)
  if (name === undefined) {
    return reader.bad('Unusable Mixin rule member name.', member.key)
  }
  const base = { name, static: member.static, position: range(member) }
  const { tag, arg, slices, markerPosition } = readRuleDecorators(
    reader,
    member,
  )
  if (named(tag, INJECTORS)) {
    normalMethod(reader, member)
    return decodeInjector(reader, tag, { base, target, arg, slices })
  }
  if (target.kind !== 'class') {
    return reader.bad('Member rules require a class target.', member)
  }
  switch (tag) {
    case 'Shadow': {
      return decodeShadow(reader, base, { member, arg })
    }
    case 'Unique': {
      normalMethod(reader, member)
      return { ...base, tag }
    }
    case 'Overwrite': {
      normalMethod(reader, member)
      const options = reader.options(arg, ['method'])
      const method = reader.method(options.get('method'))
      if (method.kind !== 'method' || method.static !== base.static) {
        return reader.bad(
          'Overwrite requires a same-staticness ordinary method.',
          member,
        )
      }
      return { ...base, tag, method }
    }
    case 'Accessor':
    case 'Invoker': {
      return decodeBridge(reader, base, { member, tag, arg })
    }
    default: {
      return reader.bad(`Unsupported Mixin marker ${tag}.`, markerPosition)
    }
  }
}

export { decodeRule }
