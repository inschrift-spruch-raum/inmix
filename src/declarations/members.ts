import type { Node, Function as OxcFunction } from 'oxc-transformer'

import {
  EMPTY_COUNT,
  SINGLE_ENTRY,
  exists,
  fieldMember,
  hasBody,
} from '#src/ast/syntax'
import type { BodyFunction } from '#src/ast/syntax'
import type { DeclarationReporter } from '#src/diagnostics'

import type { MemberRule, RuleBase } from './model.ts'
import type { DeclarationReader, DslValue } from './values.ts'

function normalMethod(reader: DeclarationReporter, member: Node): BodyFunction {
  if (!hasBody(member) || member.kind !== 'method') {
    return reader.bad(
      'Expected a plain method declaration with a body.',
      member,
    )
  }
  return member.value
}

function emptyMethod(reader: DeclarationReader, member: Node): OxcFunction {
  const fn = normalMethod(reader, member)
  if (fn.body.body.length > EMPTY_COUNT || fn.async || fn.generator) {
    return reader.bad(
      'Expected a synchronous empty method placeholder.',
      member,
    )
  }
  return fn
}

function decodeShadow(
  reader: DeclarationReader,
  base: RuleBase,
  config: { member: Node; arg: DslValue },
): MemberRule {
  const { member, arg } = config

  const options = reader.options(arg, ['target', 'kind'])
  const kind = reader.keyword(
    options.get('kind'),
    ['field', 'method'],
    'shadow kind',
  )
  const target = reader.string(options.get('target'), 'shadow target', member)
  if (kind === 'method') {
    emptyMethod(reader, member)
  } else if (!fieldMember(member) || exists(member.value)) {
    return reader.bad('Shadow fields must not have an initializer.', member)
  }
  return { ...base, tag: 'Shadow', kind, target }
}

function decodeBridge(
  reader: DeclarationReader,
  base: RuleBase,
  config: { member: Node; tag: 'Invoker' | 'Accessor'; arg: DslValue },
): MemberRule {
  const { member, tag, arg } = config

  const fn = emptyMethod(reader, member)
  if (base.name.startsWith('#')) {
    return reader.bad('Bridge methods must be public.', member)
  }
  if (tag === 'Invoker') {
    const options = reader.options(arg, ['method'])
    const method = reader.method(options.get('method'))
    const [param] = fn.params
    if (
      method.kind !== 'method'
      || method.static !== base.static
      || fn.params.length !== SINGLE_ENTRY
      || param?.type !== 'RestElement'
      || param.argument.type !== 'Identifier'
    ) {
      return reader.bad(
        'Invoker needs a named rest parameter and a matching ordinary method.',
        member,
      )
    }
    return { ...base, tag, method }
  }
  const options = reader.options(arg, ['field', 'mode'])
  const mode = reader.keyword(
    options.get('mode'),
    ['get', 'set'],
    'accessor mode',
  )
  const [param] = fn.params
  if (
    (mode === 'get' && fn.params.length > EMPTY_COUNT)
    || (mode === 'set'
      && (fn.params.length !== SINGLE_ENTRY || param?.type !== 'Identifier'))
  ) {
    return reader.bad(
      'Accessor get takes no parameters; set takes one named parameter.',
      member,
    )
  }
  return {
    ...base,
    tag,
    mode,
    field: reader.string(options.get('field'), 'accessor field', member),
  }
}

export { decodeBridge, decodeShadow, normalMethod }
