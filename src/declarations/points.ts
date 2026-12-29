import type { Expression, Range } from 'oxc-transformer'

import type { BindingsSnapshot } from '#src/ast/semantics'
import {
  EMPTY_COUNT,
  FIRST_INDEX,
  PAIR_SIZE,
  SECOND_INDEX,
  SINGLE_ENTRY,
  literalValue,
} from '#src/ast/syntax'
import type { BadDeclaration, ErrorSite } from '#src/diagnostics'
import { makeDeclarationReporter, range } from '#src/diagnostics'
import type { CalleeSelector } from '#src/markers'

import { POINTS } from './model.ts'
import type { Selector, SliceSpec } from './model.ts'
import type {
  DeclarationReader,
  DslValue,
  LiteralReaders,
  MarkerReader,
  Options,
} from './values.ts'
import { makeLiteralReaders, makeMarkerReader, readMethod } from './values.ts'

function readCallee(
  input: DslValue,
  decoder: LiteralReaders & { readonly bad: BadDeclaration },
): CalleeSelector {
  const {
    options: readOptions,
    string,
    identifier: readIdentifier,
    keyword,
    bad,
  } = decoder

  const fields = readOptions(input, [
    'from',
    'name',
    'function',
    'global',
    'receiver',
    'member',
  ])
  if (fields.size === PAIR_SIZE && fields.has('from') && fields.has('name')) {
    return {
      from: string(fields.get('from'), 'callee.from'),
      name: string(fields.get('name'), 'callee.name'),
    }
  }
  if (fields.size === SINGLE_ENTRY && fields.has('function')) {
    return {
      function: readIdentifier(fields.get('function'), 'callee.function'),
    }
  }
  if (fields.size === SINGLE_ENTRY && fields.has('global')) {
    return { global: readIdentifier(fields.get('global'), 'callee.global') }
  }
  if (
    fields.size === PAIR_SIZE
    && fields.has('receiver')
    && fields.has('member')
  ) {
    return {
      receiver: keyword(
        fields.get('receiver'),
        ['this', 'globalThis'],
        'callee.receiver',
      ),
      member: string(fields.get('member'), 'callee.member'),
    }
  }
  return bad('Expected one complete callee selector.', input)
}

function readPoint(
  input: Expression,
  decoder: LiteralReaders & {
    readonly bad: BadDeclaration
    readonly marker: MarkerReader
  },
  boundary = false,
): Selector {
  const {
    marker,
    keyword,
    bad,
    options: readOptions,
    id,
    integer,
    identifier: readIdentifier,
  } = decoder

  const { name, args, node } = marker(input)
  if (name !== 'At' || args.length === EMPTY_COUNT || args.length > PAIR_SIZE) {
    return bad('Expected At(kind[, options]).', node)
  }
  const kind = keyword(args[FIRST_INDEX], POINTS, 'At kind')
  const keys = ((): string[] => {
    if (boundary) {
      return []
    }
    return ['id', 'slice']
  })()
  if (kind !== 'HEAD' && kind !== 'TAIL') {
    keys.push('ordinal')
  }
  if (kind === 'INVOKE') {
    keys.push('callee')
  }
  if (kind === 'LOCAL') {
    keys.push('name', 'write')
  }
  if (kind === 'CONSTANT') {
    keys.push('value')
  }
  const options = ((): Options => {
    if (args[SECOND_INDEX] === undefined) {
      return new Map<string, Expression>()
    }
    return readOptions(args[SECOND_INDEX], keys)
  })()
  const base = {
    ...range(node),
    id: id(options.get('id'), 'point ID'),
    slice: id(options.get('slice'), 'slice ID'),
    ordinal: integer(options.get('ordinal'), 'ordinal'),
  }
  switch (kind) {
    case 'INVOKE': {
      return {
        ...base,
        kind,
        callee: readCallee(options.get('callee'), decoder),
      }
    }
    case 'LOCAL': {
      return {
        ...base,
        kind,
        name: readIdentifier(options.get('name'), 'local name'),
        write: keyword(options.get('write'), ['INIT', 'ASSIGN'], 'local write'),
      }
    }
    case 'CONSTANT': {
      const value = literalValue(options.get('value'))
      if (value === undefined) {
        return bad(
          'Expected a constant literal value.',
          options.get('value') ?? node,
        )
      }
      return { ...base, kind, value }
    }
    case 'HEAD':
    case 'RETURN':
    case 'TAIL': {
      return { ...base, kind }
    }
    default: {
      throw new TypeError('Unexpected normalized rule or point kind')
    }
  }
}

type PointDecoder = LiteralReaders & {
  readonly bad: BadDeclaration
  readonly marker: MarkerReader
}

function optionalBoundary(
  bound: DslValue,
  decoder: PointDecoder,
): Selector | undefined {
  if (bound !== undefined) {
    return readPoint(bound, decoder, true)
  }
  return undefined
}

function readSlice(
  input: DslValue,
  at: Range,
  decoder: LiteralReaders & {
    readonly bad: BadDeclaration
    readonly marker: MarkerReader
  },
): SliceSpec {
  const { options: readOptions, id } = decoder

  const options = readOptions(input, ['id', 'from', 'to'])
  const from = options.get('from')
  const to = options.get('to')
  return {
    ...range(at),
    id: id(options.get('id'), 'slice ID'),
    from: optionalBoundary(from, decoder),
    to: optionalBoundary(to, decoder),
  }
}

function makeDeclarationReader(
  site: ErrorSite,
  bindings: BindingsSnapshot,
): DeclarationReader {
  const { bad } = makeDeclarationReporter(site)

  const decoder = {
    ...makeLiteralReaders(bad),
    marker: makeMarkerReader(bindings, bad),
    bad,
  }

  return {
    ...decoder,
    method(input) {
      return readMethod(input, decoder)
    },
    point(input, boundary) {
      return readPoint(input, decoder, boundary)
    },
    slice(input, at) {
      return readSlice(input, at, decoder)
    },
  }
}

export { makeDeclarationReader }
