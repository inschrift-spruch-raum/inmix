import type {
  CallExpression,
  Expression,
  MemberExpression,
  Range,
} from 'oxc-transformer'

import type { ValueImport } from '#src/ast/semantics'
import { IDENTIFIER_NAME } from '#src/ast/syntax'
import type { BodyFunction } from '#src/ast/syntax'
import type { MixinLocation } from '#src/diagnostics'
import type { CalleeSelector, ConstantValue, PointKind } from '#src/markers'

const RESERVED = new Set([
  'await',
  'break',
  'case',
  'catch',
  'class',
  'const',
  'continue',
  'debugger',
  'default',
  'delete',
  'do',
  'else',
  'enum',
  'export',
  'extends',
  'false',
  'finally',
  'for',
  'function',
  'if',
  'implements',
  'import',
  'in',
  'instanceof',
  'interface',
  'let',
  'new',
  'null',
  'package',
  'private',
  'protected',
  'public',
  'return',
  'static',
  'super',
  'switch',
  'this',
  'throw',
  'true',
  'try',
  'typeof',
  'var',
  'void',
  'while',
  'with',
  'yield',
])

const UNSAFE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function validName(name: string): boolean {
  return IDENTIFIER_NAME.test(name) && !RESERVED.has(name)
}

function hasControlCharacter(value: string, through = '\u001F'): boolean {
  for (const char of value) {
    if (char <= through) {
      return true
    }
  }
  return false
}

function validModule(id: string): boolean {
  return (
    /\.(?:m?[jt]s)$/u.test(id)
    && !/[:\\?#]/u.test(id)
    && !hasControlCharacter(id, ' ')
    && id
      .split('/')
      .every((part) => part !== '' && part !== '.' && part !== '..')
  )
}

function isTypeScript(id: string): boolean {
  return id.endsWith('.ts') || id.endsWith('.mts')
}

function named<Value extends string>(
  value: string,
  choices: readonly Value[],
): value is Value {
  return choices.some((choice) => choice === value)
}

type InjectorName =
  | 'Inject'
  | 'Redirect'
  | 'ModifyArg'
  | 'ModifyArgs'
  | 'ModifyVariable'
  | 'ModifyConstant'

const INJECTION_POINTS: Readonly<Record<InjectorName, readonly PointKind[]>> = {
  Inject: ['HEAD', 'RETURN', 'TAIL', 'INVOKE'],
  Redirect: ['INVOKE'],
  ModifyArg: ['INVOKE'],
  ModifyArgs: ['INVOKE'],
  ModifyVariable: ['LOCAL'],
  ModifyConstant: ['CONSTANT'],
}

const INJECTORS: readonly InjectorName[] = [
  'Inject',
  'Redirect',
  'ModifyArg',
  'ModifyArgs',
  'ModifyVariable',
  'ModifyConstant',
]

const POINTS: readonly PointKind[] = [
  'HEAD',
  'TAIL',
  'RETURN',
  'INVOKE',
  'LOCAL',
  'CONSTANT',
]

interface MethodKey {
  readonly name: string
  readonly kind: 'constructor' | 'method' | 'get' | 'set'
  readonly static: boolean
}

interface PointSpec extends Range {
  readonly id: string | undefined
  readonly slice: string | undefined
  readonly ordinal: number | undefined
}

type Selector = PointSpec
  & (
    | { readonly kind: 'HEAD' | 'TAIL' | 'RETURN' }
    | { readonly kind: 'INVOKE'; readonly callee: CalleeSelector }
    | {
        readonly kind: 'LOCAL'
        readonly name: string
        readonly write: 'INIT' | 'ASSIGN'
      }
    | { readonly kind: 'CONSTANT'; readonly value: ConstantValue }
  )

interface SliceSpec extends Range {
  readonly id: string | undefined
  readonly from: Selector | undefined
  readonly to: Selector | undefined
}

interface RuleBase {
  readonly name: string
  readonly static: boolean
  readonly position: Range
  handler?: PreparedHandler
}

interface InjectorRule extends RuleBase {
  readonly tag: InjectorName
  readonly method: MethodKey | undefined
  readonly selectors: readonly Selector[]
  readonly slices: ReadonlyMap<string | undefined, SliceSpec>
  readonly require: number
  readonly expect: number | undefined
  readonly index: number | undefined
  readonly locals: ReadonlyMap<string, string>
}

type MemberRule = RuleBase
  & (
    | {
        readonly tag: 'Shadow'
        readonly target: string
        readonly kind: 'field' | 'method'
      }
    | { readonly tag: 'Unique' }
    | { readonly tag: 'Overwrite' | 'Invoker'; readonly method: MethodKey }
    | {
        readonly tag: 'Accessor'
        readonly field: string
        readonly mode: 'get' | 'set'
      }
  )

type Rule = InjectorRule | MemberRule

function isInjector(rule: Rule): rule is InjectorRule {
  return 'selectors' in rule
}

interface MixinDeclaration {
  readonly source: MixinLocation
  readonly name: string
  readonly module: string
  readonly target: {
    readonly kind: 'class' | 'function'
    readonly name: string
  }
  readonly priority: number
  readonly globals: ReadonlySet<string>
  readonly rules: readonly Rule[]
}

interface Signal {
  readonly node: CallExpression
  readonly value: Expression | undefined
}

interface MemberUse {
  readonly node: MemberExpression
  readonly name: string
  readonly write: boolean
  readonly delete: boolean
}

interface PreparedHandler {
  readonly fn: BodyFunction
  readonly imported: ReadonlyMap<string, ValueImport>
  readonly globals: ReadonlyMap<string, Range>
  readonly members: ReadonlyMap<string, MemberUse>
  readonly signals: ReadonlyMap<string, Signal>
}

export {
  INJECTION_POINTS,
  INJECTORS,
  type InjectorName,
  type InjectorRule,
  type MemberRule,
  type MemberUse,
  type MethodKey,
  type MixinDeclaration,
  POINTS,
  type PreparedHandler,
  type Rule,
  type RuleBase,
  type Selector,
  type Signal,
  type SliceSpec,
  UNSAFE_KEYS,
  hasControlCharacter,
  isInjector,
  isTypeScript,
  named,
  validModule,
  validName,
}
