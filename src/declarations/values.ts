import type { CallExpression, Expression, Range } from 'oxc-transformer'

import type { BindingsSnapshot } from '#src/ast/semantics'
import {
  EMPTY_COUNT,
  ESTREE_NULL,
  exists,
  literalString,
  literalValue,
  namedKey,
  unparen,
} from '#src/ast/syntax'
import type { BadDeclaration } from '#src/diagnostics'
import type { ConstantValue } from '#src/markers'

import type { MethodKey, Selector, SliceSpec } from './model.ts'
import { UNSAFE_KEYS, named, validName } from './model.ts'

type Options = ReadonlyMap<string, Expression>

type DslValue = Expression | undefined

type MarkerReader = (input: DslValue) => {
  readonly name: string
  readonly args: readonly Expression[]
  readonly node: CallExpression
}

interface LiteralReaders {
  readonly options: (input: DslValue, keys?: readonly string[]) => Options
  readonly string: (node: DslValue, label: string, at?: Range) => string
  readonly identifier: (node: DslValue, label: string) => string
  readonly integer: (
    node: DslValue,
    label: string,
    nonnegative?: boolean,
  ) => number | undefined
  readonly id: (node: DslValue, label: string) => string | undefined
  readonly keyword: <Value extends string>(
    node: DslValue,
    choices: readonly Value[],
    label: string,
  ) => Value
  readonly array: (node: Expression, label: string) => Expression[]
}

interface DeclarationReader extends LiteralReaders {
  readonly bad: BadDeclaration
  readonly marker: MarkerReader
  readonly method: (input: DslValue) => MethodKey
  readonly point: (input: Expression, boundary?: boolean) => Selector
  readonly slice: (input: DslValue, at: Range) => SliceSpec
}

function makeLiteralReaders(bad: BadDeclaration): LiteralReaders {
  function readOptions(input: DslValue, keys?: readonly string[]): Options {
    const value = ((): Expression | undefined => {
      if (input === undefined) {
        return undefined
      }
      return unparen(input)
    })()
    if (value?.type !== 'ObjectExpression') {
      return bad('Expected a literal options object.', input)
    }
    const entries = new Map<string, Expression>()
    for (const prop of value.properties) {
      if (
        prop.type !== 'Property'
        || prop.kind !== 'init'
        || prop.method
        || prop.shorthand
        || prop.computed
      ) {
        return bad('Expected a static data property.', prop)
      }
      const key = namedKey(prop.key)
      if (key === undefined || key === '' || UNSAFE_KEYS.has(key)) {
        return bad('Invalid options key.', prop.key)
      }
      if (entries.has(key) || (keys !== undefined && !keys.includes(key))) {
        return bad(`Unexpected or duplicate option ${key}.`, prop.key)
      }
      entries.set(key, prop.value)
    }
    return entries
  }
  function string(node: DslValue, label: string, at?: Range): string {
    const value = literalString(node)
    if (value === undefined || value === '') {
      return bad(`Expected a non-empty string for ${label}.`, node ?? at)
    }
    return value
  }
  function readIdentifier(node: DslValue, label: string): string {
    const value = string(node, label)
    if (!validName(value)) {
      return bad(`Invalid identifier ${value} for ${label}.`, node)
    }
    return value
  }
  function integer(
    node: DslValue,
    label: string,
    nonnegative = true,
  ): number | undefined {
    if (node === undefined) {
      return undefined
    }
    const value = literalValue(node)
    if (
      typeof value !== 'number'
      || !Number.isSafeInteger(value)
      || (nonnegative && value < EMPTY_COUNT)
    ) {
      return bad(
        `Expected ${(() => {
          if (nonnegative) {
            return 'a non-negative'
          }
          return 'a'
        })()} safe integer for ${label}.`,
        node,
      )
    }
    return value
  }
  function id(node: DslValue, label: string): string | undefined {
    if (node === undefined) {
      return undefined
    }
    const value = string(node, label)
    if (value.trim() !== value) {
      return bad(`Invalid surrounding whitespace for ${label}.`, node)
    }
    return value
  }
  function keyword<Value extends string>(
    node: DslValue,
    choices: readonly Value[],
    label: string,
  ): Value {
    const value = string(node, label)
    if (!named(value, choices)) {
      return bad(`Invalid ${label}; expected ${choices.join(' or ')}.`, node)
    }
    return value
  }
  function array(node: Expression, label: string): Expression[] {
    const value = unparen(node)
    if (value.type !== 'ArrayExpression') {
      return bad(`Expected a literal array for ${label}.`, node)
    }
    return value.elements.map((item) => {
      if (item === ESTREE_NULL || item.type === 'SpreadElement') {
        return bad(`Invalid array element for ${label}.`, item ?? node)
      }
      return item
    })
  }
  return {
    options: readOptions,
    string,
    identifier: readIdentifier,
    integer,
    id,
    keyword,
    array,
  }
}

function makeMarkerReader(
  bindings: BindingsSnapshot,
  bad: BadDeclaration,
): MarkerReader {
  function marker(input: DslValue): {
    readonly name: string
    readonly args: readonly Expression[]
    readonly node: CallExpression
  } {
    const node = ((): Expression | undefined => {
      if (input === undefined) {
        return undefined
      }
      return unparen(input)
    })()
    if (
      node?.type !== 'CallExpression'
      || node.optional
      || exists(node.typeArguments)
    ) {
      return bad('Expected a direct call to a named mixin-js import.', input)
    }
    const name = bindings.marker(unparen(node.callee))
    if (name === undefined) {
      return bad(
        'Marker must resolve to a named import from mixin-js.',
        node.callee,
      )
    }
    const args = node.arguments.map((arg) => {
      if (arg.type === 'SpreadElement') {
        return bad('Marker arguments cannot be spread.', arg)
      }
      return arg
    })
    return { name, args, node }
  }
  return marker
}

function readMethod(
  input: DslValue,
  decoder: LiteralReaders & { readonly bad: BadDeclaration },
): MethodKey {
  const { options: readOptions, string, keyword, bad } = decoder

  const value = literalString(input)
  if (value !== undefined) {
    if (value === '') {
      return bad('Empty method name.', input)
    }
    return {
      name: value,
      kind: (() => {
        if (value === 'constructor') {
          return 'constructor'
        }
        return 'method'
      })(),
      static: false,
    }
  }
  const fields = readOptions(input, ['name', 'kind', 'static'])
  const name = string(fields.get('name'), 'method name', input)
  const kind = ((): 'method' | 'get' | 'set' => {
    if (fields.has('kind')) {
      return keyword(
        fields.get('kind'),
        ['method', 'get', 'set'],
        'method kind',
      )
    }
    return 'method'
  })()
  const isStatic = ((): ConstantValue | undefined => {
    if (fields.has('static')) {
      return literalValue(fields.get('static'))
    }
    return false
  })()
  if (typeof isStatic !== 'boolean') {
    return bad('method.static must be Boolean.', fields.get('static'))
  }
  return { name, kind, static: isStatic }
}

export {
  type DeclarationReader,
  type DslValue,
  type LiteralReaders,
  type MarkerReader,
  type Options,
  makeLiteralReaders,
  makeMarkerReader,
  readMethod,
}
