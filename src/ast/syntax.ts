import type {
  Class,
  Expression,
  MethodDefinition,
  Node,
  NullLiteral,
  Function as OxcFunction,
  PropertyDefinition,
  Range,
} from 'oxc-transformer'

import type { ConstantValue } from '#src/markers'

// ESTree uses JSON null for absent syntax; library options use undefined.
function readEstreeNull(): NullLiteral['value'] {
  const decoded: unknown = JSON.parse('null')
  if (typeof decoded === 'object' && !decoded) {
    return decoded
  }
  throw new TypeError('Expected JSON null')
}

const ESTREE_NULL = readEstreeNull()

function exists<Value>(value: Value): value is NonNullable<Value> {
  return value !== undefined && value !== ESTREE_NULL
}

const EMPTY_COUNT = 0

const SINGLE_ENTRY = 1

const PAIR_SIZE = 2

const FIRST_INDEX = 0

const SECOND_INDEX = 1

const VOID_OPERAND = 0

const NEXT = 1

const INSERT_ONLY = 0

const NOT_FOUND = -1

function unparen<Value extends Node>(node: Value): Value | Expression {
  if (node.type === 'ParenthesizedExpression') {
    return unparen(node.expression)
  }
  return node
}

function runtimeExpression(node: Expression): Expression {
  if (
    node.type === 'ParenthesizedExpression'
    || node.type === 'TSAsExpression'
    || node.type === 'TSSatisfiesExpression'
    || node.type === 'TSTypeAssertion'
    || node.type === 'TSNonNullExpression'
    || node.type === 'TSInstantiationExpression'
  ) {
    return runtimeExpression(node.expression)
  }
  return node
}

function namedKey(node: Node): string | undefined {
  if (node.type === 'Identifier') {
    return node.name
  }
  if (node.type === 'PrivateIdentifier') {
    return `#${node.name}`
  }
  if (
    node.type === 'Literal'
    && (typeof node.value === 'string' || typeof node.value === 'number')
  ) {
    return String(node.value)
  }
  return undefined
}

function isFunction(
  node: Node,
): node is
  | OxcFunction
  | Extract<Expression, { type: 'ArrowFunctionExpression' }> {
  return (
    node.type === 'FunctionDeclaration'
    || node.type === 'FunctionExpression'
    || node.type === 'ArrowFunctionExpression'
    || node.type === 'TSDeclareFunction'
    || node.type === 'TSEmptyBodyFunctionExpression'
  )
}

function isClass(node: Node): node is Class {
  return node.type === 'ClassDeclaration' || node.type === 'ClassExpression'
}

function declaration(node: Node): Node | undefined {
  if (
    node.type === 'ExportNamedDeclaration'
    || node.type === 'ExportDefaultDeclaration'
  ) {
    return node.declaration ?? undefined
  }
  return node
}

const IDENTIFIER_NAME = /^[$_\p{ID_Start}][$\u200C\u200D\p{ID_Continue}]*$/u

type NameSpan = Range & { readonly name: string }

function spanKey({ start, end }: Range): string {
  return `${start}:${end}`
}

function literalValue(
  input: Expression | undefined,
): ConstantValue | undefined {
  const node = ((): Expression | undefined => {
    if (input === undefined) {
      return undefined
    }
    return unparen(input)
  })()
  if (node?.type === 'Literal') {
    const { value } = node
    if (value === ESTREE_NULL && !('regex' in node) && !('bigint' in node)) {
      return value
    }
    if (typeof value === 'number' && Number.isFinite(value)) {
      return value
    }
    if (typeof value === 'string' || typeof value === 'boolean') {
      return value
    }
  }
  if (node?.type === 'UnaryExpression' && node.operator === '-') {
    const operand = unparen(node.argument)
    if (
      operand.type === 'Literal'
      && typeof operand.value === 'number'
      && Number.isFinite(operand.value)
    ) {
      return -operand.value
    }
  }
  return undefined
}

function literalString(node: Expression | undefined): string | undefined {
  const value = literalValue(node)
  if (typeof value === 'string') {
    return value
  }
  return undefined
}

function methodMember(node: Node): node is MethodDefinition {
  return (
    node.type === 'MethodDefinition'
    || node.type === 'TSAbstractMethodDefinition'
  )
}

function fieldMember(node: Node): node is PropertyDefinition {
  return (
    node.type === 'PropertyDefinition'
    || node.type === 'TSAbstractPropertyDefinition'
  )
}

type BodyFunction = OxcFunction & { body: NonNullable<OxcFunction['body']> }

function hasFunctionBody(node: OxcFunction): node is BodyFunction {
  return node.body !== ESTREE_NULL
}

function hasBody(
  member: Node,
): member is MethodDefinition & { value: BodyFunction } {
  return methodMember(member) && exists(member.value.body)
}

function isTypeDeclaration(node: Node): boolean {
  return (
    node.type === 'TSTypeAliasDeclaration'
    || node.type === 'TSInterfaceDeclaration'
  )
}

function directiveCount(body: BodyFunction['body']): number {
  const count = body.body.findIndex(
    (item) =>
      item.type !== 'ExpressionStatement' || typeof item.directive !== 'string',
  )
  if (count === NOT_FOUND) {
    return body.body.length
  }
  return count
}

type ClassMember = Class['body']['body'][number]

export {
  type BodyFunction,
  type ClassMember,
  EMPTY_COUNT,
  ESTREE_NULL,
  FIRST_INDEX,
  IDENTIFIER_NAME,
  INSERT_ONLY,
  NEXT,
  type NameSpan,
  PAIR_SIZE,
  SECOND_INDEX,
  SINGLE_ENTRY,
  VOID_OPERAND,
  declaration,
  directiveCount,
  exists,
  fieldMember,
  hasBody,
  hasFunctionBody,
  isClass,
  isFunction,
  isTypeDeclaration,
  literalString,
  literalValue,
  methodMember,
  namedKey,
  runtimeExpression,
  spanKey,
  unparen,
}
