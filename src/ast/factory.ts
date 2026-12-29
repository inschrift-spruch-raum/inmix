import { createNode } from 'oxc-transformer'
import type {
  ArrayExpression,
  ArrowFunctionExpression,
  AssignmentExpression,
  BinaryExpression,
  BlockStatement,
  CallExpression,
  Expression,
  ExpressionStatement,
  IdentifierReference,
  IfStatement,
  MemberExpression,
  MethodDefinition,
  Node,
  NumericLiteral,
  ObjectExpression,
  ObjectProperty,
  ParamPattern,
  PrivateIdentifier,
  ReturnStatement,
  SpreadElement,
  Statement,
  StringLiteral,
  ThisExpression,
  UnaryExpression,
  VariableDeclaration,
} from 'oxc-transformer'

import {
  ESTREE_NULL,
  IDENTIFIER_NAME,
  SINGLE_ENTRY,
  VOID_OPERAND,
} from './syntax.ts'
import type { BodyFunction } from './syntax.ts'
import { walk } from './traversal.ts'

function identifier(name: string): IdentifierReference {
  return createNode('Identifier', { name })
}

function stringNode(value: string): StringLiteral {
  return { type: 'Literal', value, raw: ESTREE_NULL, start: 0, end: 0 }
}

function numberNode(value: number): NumericLiteral {
  return { type: 'Literal', start: 0, end: 0, value, raw: ESTREE_NULL }
}

function voidZero(): UnaryExpression {
  return createNode('UnaryExpression', {
    operator: 'void',
    argument: numberNode(VOID_OPERAND),
    prefix: true,
  })
}

function self(): ThisExpression {
  return createNode('ThisExpression', {})
}

function propertyOf(object: Expression, name: string): MemberExpression {
  if (name.startsWith('#')) {
    return createNode('MemberExpression', {
      object,
      property: createNode('PrivateIdentifier', {
        name: name.slice(SINGLE_ENTRY),
      }),
      computed: false,
      optional: false,
    })
  }
  if (!IDENTIFIER_NAME.test(name)) {
    return createNode('MemberExpression', {
      object,
      property: stringNode(name),
      computed: true,
      optional: false,
    })
  }
  return createNode('MemberExpression', {
    object,
    property: identifier(name),
    computed: false,
    optional: false,
  })
}

function indexOfValue(object: Expression, index: number): MemberExpression {
  return createNode('MemberExpression', {
    object,
    property: numberNode(index),
    computed: true,
    optional: false,
  })
}

function call(
  callee: Expression,
  args: CallExpression['arguments'],
): CallExpression {
  return createNode('CallExpression', {
    callee,
    arguments: args,
    optional: false,
  })
}

function builtin(
  name: string,
  method: string,
  args: Expression[],
): CallExpression {
  return call(propertyOf(identifier(name), method), args)
}

function assign(
  left: IdentifierReference | MemberExpression,
  right: Expression,
): AssignmentExpression {
  return createNode('AssignmentExpression', { operator: '=', left, right })
}

function spread(argument: Expression): SpreadElement {
  return createNode('SpreadElement', { argument })
}

function arrayNode(
  elements: Expression[] | [ReturnType<typeof spread>],
): ArrayExpression {
  return createNode('ArrayExpression', { elements })
}

function objectNode(
  entries: readonly (readonly [string, Expression])[],
): ObjectExpression {
  const properties = entries.map(([key, value]): ObjectProperty => ({
    type: 'Property',
    start: 0,
    end: 0,
    kind: 'init',
    key: stringNode(key),
    value,
    method: false,
    shorthand: false,
    computed: false,
  }))
  return createNode('ObjectExpression', { properties })
}

function expressionStatement(expression: Expression): ExpressionStatement {
  return createNode('ExpressionStatement', { expression })
}

function block(body: Statement[]): BlockStatement {
  return createNode('BlockStatement', { body })
}

function returnNode(argument?: Expression): ReturnStatement {
  return createNode('ReturnStatement', { argument: argument ?? ESTREE_NULL })
}

function variable(
  kind: 'let' | 'const',
  name: string,
  init?: Expression,
): VariableDeclaration {
  return createNode('VariableDeclaration', {
    kind,
    declarations: [
      createNode('VariableDeclarator', {
        id: identifier(name),
        init: init ?? ESTREE_NULL,
      }),
    ],
  })
}

function arrow(
  params: ParamPattern[],
  body: BodyFunction['body'],
  isAsync = false,
): ArrowFunctionExpression {
  return createNode('ArrowFunctionExpression', {
    id: ESTREE_NULL,
    async: isAsync,
    generator: false,
    params,
    body,
    expression: false,
  })
}

function ifStatement(test: Expression, consequent: Statement): IfStatement {
  return createNode('IfStatement', { test, consequent, alternate: ESTREE_NULL })
}

function compare(
  operator: '===' | '!==',
  left: Expression,
  right: Expression,
): BinaryExpression {
  return { type: 'BinaryExpression', start: 0, end: 0, operator, left, right }
}

function freeze(value: Expression): CallExpression {
  return builtin('Object', 'freeze', [value])
}

function markSynthetic(node: Node): void {
  walk(node, ({ node: part }) => {
    part.start = 0
    part.end = 0
    delete part.range
  })
}

function handlerLiteral(handler: BodyFunction): ArrowFunctionExpression {
  return arrow(handler.params, handler.body, handler.async)
}

function arrayCopy(name: string): ArrayExpression {
  const arg = spread(identifier(name))
  return arrayNode([arg])
}

function newMethod(
  name: string,
  isStatic: boolean,
  value: BodyFunction,
): MethodDefinition {
  const key = (():
    | IdentifierReference
    | StringLiteral
    | (PrivateIdentifier & { type: 'PrivateIdentifier' }) => {
    if (name.startsWith('#')) {
      return createNode('PrivateIdentifier', { name: name.slice(SINGLE_ENTRY) })
    }
    return ((): IdentifierReference | StringLiteral => {
      if (IDENTIFIER_NAME.test(name)) {
        return identifier(name)
      }
      return stringNode(name)
    })()
  })()
  return createNode('MethodDefinition', {
    key,
    value,
    computed: false,
    static: isStatic,
    kind: 'method',
    decorators: [],
  })
}

export {
  arrayCopy,
  arrayNode,
  arrow,
  assign,
  block,
  builtin,
  call,
  compare,
  expressionStatement,
  freeze,
  handlerLiteral,
  identifier,
  ifStatement,
  indexOfValue,
  markSynthetic,
  newMethod,
  numberNode,
  objectNode,
  propertyOf,
  returnNode,
  self,
  spread,
  stringNode,
  variable,
  voidZero,
}
