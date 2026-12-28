/** Static Mixin declarations and an Oxc source-weaving plugin. @module mixin-js */
import {
  createNode,
  isNode,
  oxc_transform_typescript,
  transform,
  visitorKeys,
} from 'oxc-transformer'
import type {
  ArrayExpression,
  ArrowFunctionExpression,
  AssignmentExpression,
  AwaitExpression,
  BinaryExpression,
  BlockStatement,
  CallExpression,
  Class,
  Expression,
  ExpressionStatement,
  IdentifierReference,
  IfStatement,
  ImportDeclaration,
  MemberExpression,
  MethodDefinition,
  Node,
  NullLiteral,
  NumericLiteral,
  ObjectExpression,
  ObjectProperty,
  Function as OxcFunction,
  ParamPattern,
  PluginInput,
  PluginOutput,
  PrivateIdentifier,
  Program,
  PropertyDefinition,
  Range,
  ReturnStatement,
  SemanticSnapshot,
  SpreadElement,
  Statement,
  StringLiteral,
  TSType,
  ThisExpression,
  TransformPlugin,
  UnaryExpression,
  VariableDeclaration,
} from 'oxc-transformer'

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
const DIRECTORY_END = -1
const INSERT_ONLY = 0
const NOT_FOUND = -1
const DEFAULT_PRIORITY = 1000

/**
 * One independently supplied ESM declaration module, identified relative to the
 * logical project root.
 */
type MixinSource =
  | { readonly id: string; readonly code: string; readonly url?: never }
  | { readonly id: string; readonly url: URL; readonly code?: never }
/** Host-provided I/O; the library cannot open a URL on its own. */
type SourceReader = (url: URL, signal?: AbortSignal) => Promise<string>
interface LoadOptions {
  readonly read?: SourceReader
  readonly signal?: AbortSignal
}
interface PluginOptions extends LoadOptions {
  readonly sources: readonly MixinSource[]
}
const loadedBrand = Symbol('LoadedMixins')
/** Immutable, reusable result of a successful load. */
interface LoadedMixins {
  readonly [loadedBrand]: true
  readonly targetModules: readonly string[]
}

interface MixinTargetOptions {
  readonly module: string
  readonly priority?: number
  readonly globals?: readonly string[]
}
type MixinOptions = MixinTargetOptions
  & (
    | { readonly class: string; readonly function?: never }
    | { readonly function: string; readonly class?: never }
  )
interface MethodSelector {
  readonly name: string
  readonly kind?: 'method' | 'get' | 'set'
  readonly static?: boolean
}
type MethodTarget = string | MethodSelector
type ConstantValue = string | number | boolean | null
type CalleeSelector =
  | { readonly from: string; readonly name: string }
  | { readonly function: string }
  | { readonly global: string }
  | { readonly receiver: 'this' | 'globalThis'; readonly member: string }
interface PointOptions {
  readonly id?: string
  readonly slice?: string
}
interface OrdinalPointOptions extends PointOptions {
  readonly ordinal?: number
}
interface InvokePointOptions extends OrdinalPointOptions {
  readonly callee: CalleeSelector
}
interface LocalPointOptions extends OrdinalPointOptions {
  readonly name: string
  readonly write: 'INIT' | 'ASSIGN'
}
interface ConstantPointOptions extends OrdinalPointOptions {
  readonly value: ConstantValue
}
type PointKind = 'HEAD' | 'RETURN' | 'TAIL' | 'INVOKE' | 'LOCAL' | 'CONSTANT'
declare const atBrand: unique symbol
/** Static selector produced by an `At(...)` declaration. */
interface InjectionPoint<Kind extends PointKind = PointKind> {
  readonly [atBrand]: Kind
}
interface SliceOptions {
  readonly id?: string
  readonly from?: InjectionPoint
  readonly to?: InjectionPoint
}
interface InjectionOptions<Kind extends PointKind> {
  readonly method?: MethodTarget
  readonly at:
    | InjectionPoint<Kind>
    | readonly [InjectionPoint<Kind>, ...InjectionPoint<Kind>[]]
  readonly require?: number
  readonly expect?: number
}
interface InjectOptions extends InjectionOptions<
  'HEAD' | 'RETURN' | 'TAIL' | 'INVOKE'
> {
  readonly locals?: Readonly<Record<string, string>>
}
type RedirectOptions = InjectionOptions<'INVOKE'>
interface ModifyArgOptions extends InjectionOptions<'INVOKE'> {
  readonly index: number
}
type ModifyArgsOptions = InjectionOptions<'INVOKE'>
type ModifyVariableOptions = InjectionOptions<'LOCAL'>
type ModifyConstantOptions = InjectionOptions<'CONSTANT'>
interface ShadowOptions {
  readonly target: string
  readonly kind: 'field' | 'method'
}
interface OverwriteOptions {
  readonly method: MethodTarget
}
interface AccessorOptions {
  readonly field: string
  readonly mode: 'get' | 'set'
}
interface InvokerOptions {
  readonly method: MethodTarget
}

/** A shallow, read-only input snapshot for an `Inject` invocation. */
interface InjectionContext {
  /** Actual entry arguments; parameter defaults do not fill absent slots. */
  readonly args: readonly unknown[]
  /** Already evaluated original value at a `RETURN`, or `undefined`. */
  readonly returnValue: unknown
  /** The matching selector's ID, if named. */
  readonly pointId: string | undefined
  /** The current values of the explicitly requested target locals. */
  readonly locals: Readonly<Record<string, unknown>>
}
interface RedirectContext {
  readonly receiver: unknown
  readonly callee: unknown
  readonly args: readonly unknown[]
}
declare const returnBrand: unique symbol
/** A compile-time-only control return, not a runtime result or context method. */
interface ReturnSignal<Value> {
  readonly [returnBrand]: true
  readonly value: Value
}

type ClassMarker = <
  ClassValue extends abstract new (...args: never[]) => unknown,
>(
  value: ClassValue,
  context: ClassDecoratorContext<ClassValue>,
) => void
type MethodMarker = <Receiver, Args extends unknown[], Result>(
  value: (this: Receiver, ...args: Args) => Result,
  context: ClassMethodDecoratorContext<
    Receiver,
    (this: Receiver, ...args: Args) => Result
  >,
) => void
type FieldMarker = <Receiver, Value>(
  value: undefined,
  context: ClassFieldDecoratorContext<Receiver, Value>,
) => void
interface AtMarker {
  <KValue extends 'HEAD' | 'TAIL'>(
    kind: KValue,
    options?: PointOptions,
  ): InjectionPoint<KValue>
  (kind: 'RETURN', options?: OrdinalPointOptions): InjectionPoint<'RETURN'>
  (kind: 'INVOKE', options: InvokePointOptions): InjectionPoint<'INVOKE'>
  (kind: 'LOCAL', options: LocalPointOptions): InjectionPoint<'LOCAL'>
  (kind: 'CONSTANT', options: ConstantPointOptions): InjectionPoint<'CONSTANT'>
}
interface ShadowMarker {
  (options: ShadowOptions & { readonly kind: 'field' }): FieldMarker
  (options: ShadowOptions & { readonly kind: 'method' }): MethodMarker
}
interface ReturnMarker {
  (): ReturnSignal<void>
  <Value>(value: Value): ReturnSignal<Value>
}
function compileTimeOnly(): never {
  throw new TypeError(
    'Mixin markers are static declarations; pass their source text to loadMixins or createMixinPlugin instead of importing the declaration at runtime.',
  )
}
/** Identify a target module and a named class or function in it. */
const Mixin: (options: MixinOptions) => ClassMarker = compileTimeOnly
/** Locate an injection point in the original target source. */
const At: AtMarker = compileTimeOnly
/** Limit one injector's search to an inclusive range in the same function. */
const Slice: (options: SliceOptions) => MethodMarker = compileTimeOnly
/** Observe an injection point and optionally directly return a `Return` signal. */
const Inject: (options: InjectOptions) => MethodMarker = compileTimeOnly
/**
 * Replace a selected call after evaluating its original receiver, callee, and
 * arguments.
 */
const Redirect: (options: RedirectOptions) => MethodMarker = compileTimeOnly
/** Modify one positional argument just after that argument is evaluated. */
const ModifyArg: (options: ModifyArgOptions) => MethodMarker = compileTimeOnly
/** Modify all evaluated arguments without changing the original call's receiver. */
const ModifyArgs: (options: ModifyArgsOptions) => MethodMarker = compileTimeOnly
/** Modify the value of a selected local declaration or assignment. */
const ModifyVariable: (options: ModifyVariableOptions) => MethodMarker =
  compileTimeOnly
/** Replace a constant at its original expression position. */
const ModifyConstant: (options: ModifyConstantOptions) => MethodMarker =
  compileTimeOnly
/** Bind a Mixin placeholder to a real target member. */
const Shadow: ShadowMarker = compileTimeOnly
/** Move a helper method into a fresh true private target member. */
const Unique: () => MethodMarker = compileTimeOnly
/** Replace a target method body without replacing its signature or decorators. */
const Overwrite: (options: OverwriteOptions) => MethodMarker = compileTimeOnly
/** Add a method that reads or writes an explicitly declared field. */
const Accessor: (options: AccessorOptions) => MethodMarker = compileTimeOnly
/** Add a method that calls an explicitly declared target method. */
const Invoker: (options: InvokerOptions) => MethodMarker = compileTimeOnly
/** In an Inject handler, directly return this marker to end the target path. */
const Return: ReturnMarker = compileTimeOnly

type MixinIssueCode =
  | 'SOURCE'
  | 'DECLARATION'
  | 'TARGET'
  | 'MATCH_COUNT'
  | 'UNSUPPORTED'
  | 'BINDING'
  | 'CONFLICT'
interface MixinLocation {
  readonly id: string
  readonly url?: string
  /** Zero-based, end-exclusive UTF-16 offsets in the named input. */
  readonly range?: Readonly<Range>
}
interface MixinIssue {
  readonly code: MixinIssueCode
  readonly phase: 'load' | 'weave'
  readonly message: string
  readonly source: MixinLocation
  readonly target?: MixinLocation
  readonly rule?: string
  readonly pointId?: string
  readonly sliceId?: string
  readonly boundary?: 'from' | 'to'
  readonly capture?: string
  readonly require?: number
  readonly expect?: number
  readonly actual?: number
  readonly related?: readonly MixinLocation[]
}
/** A load or weave failure; Oxc may expose it through the rejection's `cause`. */
class MixinError extends Error {
  public override readonly name = 'MixinError'
  public readonly issues: readonly MixinIssue[]

  public constructor(issues: readonly MixinIssue[], options?: ErrorOptions) {
    super(
      issues
        .map((issue) => `${issue.code}: ${issue.source.id}: ${issue.message}`)
        .join('\n'),
      options,
    )
    this.issues = Object.freeze([...issues])
  }
}

type IssueDetails = Omit<MixinIssue, 'code' | 'phase' | 'message' | 'source'>
interface ErrorSite {
  readonly source: MixinLocation
  readonly phase: MixinIssue['phase']
  readonly details?: IssueDetails
}
function range({ start, end }: Range): Range {
  return { start, end }
}
function fail(
  site: ErrorSite,
  code: MixinIssueCode,
  config: {
    message: string
    at?: Range | undefined
    details?: IssueDetails | undefined
  },
): never {
  const { message, at, details } = config

  const source = ((): MixinLocation => {
    if (at === undefined) {
      return site.source
    }
    return { ...site.source, range: range(at) }
  })()
  throw new MixinError([
    { code, phase: site.phase, message, source, ...site.details, ...details },
  ])
}

interface Site {
  readonly node: Node
  readonly up: Site | undefined
  readonly field: string | undefined
  readonly index: number | undefined
}
type Enter = ((site: Site) => boolean) | ((site: Site) => void)
type Exit = (site: Site) => void

// Oxc's visitor keys are the single definition of child fields. These sites never enter AST output.
function visitSite(site: Site, enter: Enter, exit?: Exit): void {
  if (enter(site) === false) {
    exit?.(site)
    return
  }
  for (const field of visitorKeys[site.node.type] ?? []) {
    const child: unknown = Reflect.get(site.node, field)
    if (Array.isArray(child)) {
      for (const [index, item] of child.entries()) {
        if (isNode(item)) {
          visitSite({ node: item, up: site, field, index }, enter, exit)
        }
      }
    } else if (isNode(child)) {
      visitSite({ node: child, up: site, field, index: undefined }, enter, exit)
    }
  }
  exit?.(site)
}
function walk(node: Node, enter: Enter, exit?: Exit): void {
  visitSite(
    { node, up: undefined, field: undefined, index: undefined },
    enter,
    exit,
  )
}
function replaceAt({ up, field, index }: Site, node: Node): void {
  if (up === undefined || field === undefined) {
    throw new Error('Cannot replace the AST root here')
  }
  if (index === undefined) {
    Reflect.set(up.node, field, node)
  } else {
    const slots: unknown = Reflect.get(up.node, field)
    if (!Array.isArray(slots)) {
      throw new TypeError('Expected an AST list')
    }
    slots[index] = node
  }
}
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
function isReferenceSite({ up, field }: Site): boolean {
  const parent = up?.node
  if (parent === undefined) {
    return false
  }
  if (field === 'key' && 'computed' in parent && !parent.computed) {
    return false
  }
  if (
    field === 'property'
    && parent.type === 'MemberExpression'
    && !parent.computed
  ) {
    return false
  }
  return (
    field !== 'label'
    && !parent.type.startsWith('Import')
    && parent.type !== 'MetaProperty'
  )
}

const MARKER_MODULE = 'mixin-js'
const IDENTIFIER_NAME = /^[$_\p{ID_Start}][$\u200C\u200D\p{ID_Continue}]*$/u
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

interface ValueImport {
  readonly declaration: ImportDeclaration
  readonly name: string
  readonly kind: 'named' | 'default' | 'namespace'
}
type ReferenceRecord = SemanticSnapshot['references'][number]
type SymbolEntry = Readonly<SemanticSnapshot['symbols'][number]>
type NameSpan = Range & { readonly name: string }
function spanKey({ start, end }: Range): string {
  return `${start}:${end}`
}
interface BindingsSnapshot {
  readonly declared: (node: NameSpan) => SymbolEntry | undefined
  readonly reference: (node: NameSpan) => ReferenceRecord | undefined
  readonly symbol: (node: NameSpan) => SymbolEntry | undefined
  readonly imported: (node: NameSpan) => ValueImport | undefined
  readonly marker: (node: Node) => string | undefined
}
function makeBindingsSnapshot(
  program: Program,
  semantic: SemanticSnapshot,
): BindingsSnapshot {
  const stateImports = new Map<number, ValueImport>()
  const stateDeclarations = new Map<string, SymbolEntry>()
  const stateSymbols = new Map<number, SymbolEntry>()
  const stateReferences = new Map<string, ReferenceRecord>()
  function declared(node: NameSpan): SymbolEntry | undefined {
    const binding = stateDeclarations.get(spanKey(node))
    if (binding?.name === node.name) {
      return binding
    }
    return undefined
  }
  function indexImport(item: ImportDeclaration): void {
    if (item.importKind === 'type') {
      return
    }
    for (const specifier of item.specifiers) {
      const binding = declared(specifier.local)
      if (binding !== undefined) {
        if (specifier.type === 'ImportDefaultSpecifier') {
          stateImports.set(binding.id, {
            declaration: item,
            kind: 'default',
            name: 'default',
          })
        } else if (specifier.type === 'ImportNamespaceSpecifier') {
          stateImports.set(binding.id, {
            declaration: item,
            kind: 'namespace',
            name: '*',
          })
        } else if (specifier.importKind !== 'type') {
          const name = namedKey(specifier.imported) ?? ''
          stateImports.set(binding.id, {
            declaration: item,
            kind: 'named',
            name,
          })
        }
      }
    }
  }

  function reference(node: NameSpan): ReferenceRecord | undefined {
    const ref = stateReferences.get(spanKey(node))
    if (ref?.name === node.name) {
      return ref
    }
    return undefined
  }
  function symbol(node: NameSpan): SymbolEntry | undefined {
    const id = reference(node)?.symbolId
    if (id === undefined) {
      return undefined
    }
    return stateSymbols.get(id)
  }
  function imported(node: NameSpan): ValueImport | undefined {
    const id = reference(node)?.symbolId
    if (id === undefined) {
      return undefined
    }
    return stateImports.get(id)
  }
  function marker(node: Node): string | undefined {
    if (node.type !== 'Identifier') {
      return undefined
    }
    const binding = imported(node)
    if (
      binding?.declaration.source.value === MARKER_MODULE
      && binding.kind === 'named'
    ) {
      return binding.name
    }
    return undefined
  }
  for (const ref of semantic.references) {
    if (!ref.flags.includes('Type')) {
      stateReferences.set(spanKey(ref.range), ref)
    }
  }
  for (const binding of semantic.symbols) {
    stateSymbols.set(binding.id, binding)
    stateDeclarations.set(spanKey(binding.range), binding)
  }
  for (const item of program.body) {
    if (item.type === 'ImportDeclaration') {
      indexImport(item)
    }
  }
  return { declared, reference, symbol, imported, marker }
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
type Options = ReadonlyMap<string, Expression>
type DslValue = Expression | undefined
function literalValue(input: DslValue): ConstantValue | undefined {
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
function literalString(node: DslValue): string | undefined {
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

type BadDeclaration = (message: string, node?: Range) => never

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
  function bad(message: string, node?: Range): never {
    return fail(site, 'DECLARATION', { message, at: node })
  }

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

type BodyFunction = OxcFunction & { body: NonNullable<OxcFunction['body']> }
function hasFunctionBody(node: OxcFunction): node is BodyFunction {
  return node.body !== ESTREE_NULL
}
function hasBody(
  member: Node,
): member is MethodDefinition & { value: BodyFunction } {
  return methodMember(member) && exists(member.value.body)
}
function normalMethod(reader: DeclarationReader, member: Node): BodyFunction {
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

function checked<Value>(
  issues: MixinIssue[],
  action: () => Value,
): Value | undefined {
  try {
    return action()
  } catch (error) {
    if (!(error instanceof MixinError)) {
      throw error
    }
    issues.push(...error.issues)
    return undefined
  }
}
function declaredGlobals(
  reader: DeclarationReader,
  input: DslValue,
): ReadonlySet<string> {
  const globals = new Set<string>()
  if (input !== undefined) {
    for (const node of reader.array(input, 'globals')) {
      const name = reader.identifier(node, 'global name')
      if (globals.has(name)) {
        return reader.bad(`Duplicate global name ${name}.`, node)
      }
      globals.add(name)
    }
  }
  return globals
}
function decodeMixin(
  node: Class,
  site: ErrorSite,
  bindings: BindingsSnapshot,
): MixinDeclaration {
  const reader = makeDeclarationReader(site, bindings)
  const [decorator] = node.decorators
  if (
    node.id === ESTREE_NULL
    || node.declare === true
    || node.superClass !== ESTREE_NULL
    || decorator === undefined
    || node.decorators.length !== SINGLE_ENTRY
  ) {
    return reader.bad(
      'Expected a named Mixin class with one decorator and no superclass.',
      node,
    )
  }
  const mark = reader.marker(decorator.expression)
  if (mark.name !== 'Mixin' || mark.args.length !== SINGLE_ENTRY) {
    return reader.bad('Expected exactly one @Mixin(options).', decorator)
  }
  const options = reader.options(mark.args[FIRST_INDEX], [
    'module',
    'class',
    'function',
    'priority',
    'globals',
  ])
  const module = reader.string(options.get('module'), 'target module', node)
  if (!validModule(module)) {
    return reader.bad(
      'Target module must be a root-relative POSIX source ID.',
      options.get('module'),
    )
  }
  if (options.has('class') === options.has('function')) {
    return reader.bad(
      'Mixin must target exactly one named class or function.',
      node,
    )
  }
  const kind = ((): 'class' | 'function' => {
    if (options.has('class')) {
      return 'class'
    }
    return 'function'
  })()
  const target = {
    kind,
    name: reader.identifier(options.get(kind), kind),
  } as const
  const globals = declaredGlobals(reader, options.get('globals'))
  const priority =
    reader.integer(options.get('priority'), 'priority', false)
    ?? DEFAULT_PRIORITY
  const keys = new Set<string>()
  const issues: MixinIssue[] = []
  const rules: Rule[] = []
  for (const member of node.body.body) {
    const rule = checked(issues, () => {
      const decoded = decodeRule(reader, member, target)
      const key = `${decoded.static}:${decoded.name}`
      if (keys.has(key)) {
        return reader.bad(`Duplicate Mixin member ${decoded.name}.`, member)
      }
      keys.add(key)
      return decoded
    })
    if (rule !== undefined) {
      rules.push(rule)
    }
  }
  if (issues.length > EMPTY_COUNT) {
    throw new MixinError(issues)
  }
  if (rules.length === EMPTY_COUNT) {
    return reader.bad('Mixin class contains no rules.', node)
  }
  return {
    source: { ...site.source, range: range(node) },
    name: node.id.name,
    module,
    target,
    priority,
    globals,
    rules,
  }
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
function enclosingFunction(site: Site): Node | undefined {
  for (let parent = site.up; parent !== undefined; parent = parent.up) {
    if (isFunction(parent.node)) {
      return parent.node
    }
  }
  return undefined
}
function skipParens(site: Site): Site {
  let outer = site
  while (outer.up?.node.type === 'ParenthesizedExpression') {
    outer = outer.up
  }
  return outer
}
function directSignal(
  reader: DeclarationReader,
  rule: Rule,
  config: { fn: BodyFunction; site: Site },
): Signal {
  const { fn, site } = config

  const readIdentifier = skipParens(site)
  const invocation = readIdentifier.up
  if (
    rule.tag !== 'Inject'
    || invocation?.node.type !== 'CallExpression'
    || readIdentifier.field !== 'callee'
    || invocation.node.optional
    || invocation.node.arguments.length > SINGLE_ENTRY
  ) {
    return reader.bad(
      'Return must be called directly in a return of the Inject handler.',
      site.node,
    )
  }
  const direct = skipParens(invocation)
  if (
    direct.up?.node.type !== 'ReturnStatement'
    || enclosingFunction(direct.up) !== fn
  ) {
    return reader.bad(
      'Return cannot escape the direct Inject handler return.',
      site.node,
    )
  }
  const [value] = invocation.node.arguments
  if (value?.type === 'SpreadElement') {
    return reader.bad('Return does not accept spread.', value)
  }
  return { node: invocation.node, value }
}
function usesHandlerReceiver(site: Site, root: Node): boolean {
  for (
    let child = site, parent = site.up;
    parent !== undefined;
    child = parent, parent = parent.up
  ) {
    if (parent.node === root) {
      return true
    }
    const { node } = parent
    if (isFunction(node) && node.type !== 'ArrowFunctionExpression') {
      return false
    }
    if (node.type === 'StaticBlock') {
      return false
    }
    if (
      isClass(node)
      && child.field !== 'superClass'
      && child.field !== 'decorators'
    ) {
      // Computed names evaluate in the enclosing receiver rather than in an element body.
      let element: Site = site
      while (element.up !== undefined && element.up.up !== child) {
        element = element.up
      }
      if (element.field !== 'key' && element.field !== 'decorators') {
        return false
      }
    }
  }
  return false
}
function targetPatternChild(node: Node, field: string | undefined): boolean {
  if (node.type === 'AssignmentPattern') {
    return field === 'left'
  }
  if (node.type === 'Property') {
    return field === 'value'
  }
  const containers: readonly Node['type'][] = [
    'RestElement',
    'ArrayPattern',
    'ObjectPattern',
    'ParenthesizedExpression',
    'TSNonNullExpression',
    'TSAsExpression',
    'TSTypeAssertion',
  ]
  return containers.includes(node.type)
}
function isWritePosition(site: Site): { write: boolean; delete: boolean } {
  for (let current = site; current.up !== undefined; current = current.up) {
    const {
      field,
      up: { node },
    } = current
    if (node.type === 'UnaryExpression') {
      const deletes = node.operator === 'delete'
      return { write: deletes, delete: deletes }
    }
    if (node.type === 'UpdateExpression') {
      return { write: true, delete: false }
    }
    if (
      node.type === 'ForInStatement'
      || node.type === 'ForOfStatement'
      || node.type === 'AssignmentExpression'
    ) {
      return { write: field === 'left', delete: false }
    }
    if (!targetPatternChild(node, field)) {
      return { write: false, delete: false }
    }
  }
  return { write: false, delete: false }
}
function isDirectEval(node: Node, bindings: BindingsSnapshot): boolean {
  if (node.type !== 'CallExpression' || node.optional) {
    return false
  }
  const callee = runtimeExpression(node.callee)
  return (
    callee.type === 'Identifier'
    && callee.name === 'eval'
    && bindings.symbol(callee) === undefined
  )
}
function nestedPrivate(name: string, site: Site, root: Node): boolean {
  for (
    let loc = site.up;
    loc !== undefined && loc.node !== root;
    loc = loc.up
  ) {
    if (
      isClass(loc.node)
      && loc.node.body.body.some(
        (member) =>
          'key' in member
          && member.key.type === 'PrivateIdentifier'
          && member.key.name === name,
      )
    ) {
      return true
    }
  }
  return false
}
const UNSUPPORTED_HANDLER_NODES = new Set<Node['type']>([
  'TSEnumDeclaration',
  'TSModuleDeclaration',
  'TSImportEqualsDeclaration',
  'TSParameterProperty',
  'ImportExpression',
  'Decorator',
])
function validateHandlerSyntax(
  reader: DeclarationReader,
  mixin: MixinDeclaration,
  config: { fn: BodyFunction; site: Site; bindings: BindingsSnapshot },
): void {
  const { fn, site, bindings } = config

  const { node, up, field } = site
  if (UNSUPPORTED_HANDLER_NODES.has(node.type)) {
    reader.bad(`Unsupported handler syntax ${node.type}.`, node)
  }
  if (node.type === 'MetaProperty') {
    if (node.meta.name === 'import' || usesHandlerReceiver(site, fn)) {
      reader.bad(
        'The handler cannot use import.meta or its outer new.target.',
        node,
      )
    }
    return
  }
  if (node.type === 'Super') {
    if (usesHandlerReceiver(site, fn)) {
      reader.bad('The handler cannot use outer super.', node)
    }
    return
  }
  if (node.type === 'ThisExpression') {
    if (mixin.target.kind === 'function' && usesHandlerReceiver(site, fn)) {
      reader.bad('A function-target handler has no receiver.', node)
    }
    return
  }
  if (node.type === 'CallExpression') {
    if (isDirectEval(node, bindings)) {
      reader.bad('Direct eval cannot be migrated.', node)
    }
    return
  }
  if (node.type === 'PrivateIdentifier') {
    if (nestedPrivate(node.name, site, fn)) {
      return
    }
    const parent = up?.node
    if (
      parent?.type !== 'MemberExpression'
      || field !== 'property'
      || runtimeExpression(parent.object).type !== 'ThisExpression'
      || !usesHandlerReceiver(site, fn)
    ) {
      reader.bad(
        'A private Mixin name may only be used on the handler receiver.',
        node,
      )
    }
  }
}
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
  readonly reader: DeclarationReader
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
  const reader = makeDeclarationReader(site, bindings)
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

function isTypeDeclaration(node: Node): boolean {
  return (
    node.type === 'TSTypeAliasDeclaration'
    || node.type === 'TSInterfaceDeclaration'
  )
}
function verifyMixinImport(
  reader: DeclarationReader,
  node: ImportDeclaration,
): void {
  if (node.source.value !== MARKER_MODULE || node.importKind === 'type') {
    return
  }
  if (
    node.attributes.length > EMPTY_COUNT
    || exists(node.phase)
    || node.specifiers.some((spec) => spec.type !== 'ImportSpecifier')
  ) {
    reader.bad('mixin-js markers require ordinary named imports.', node)
  }
}
function captureClass(
  mixin: MixinDeclaration,
  node: Class,
  config: { bindings: BindingsSnapshot; validateOnly: boolean },
): void {
  const { bindings, validateOnly } = config

  const issues: MixinIssue[] = []
  for (const rule of mixin.rules) {
    if (!(rule.tag === 'Shadow')) {
      const member = node.body.body.find(
        (candidate) =>
          methodMember(candidate)
          && candidate.static === rule.static
          && namedKey(candidate.key) === rule.name,
      )
      if (member === undefined) {
        fail({ phase: 'load', source: mixin.source }, 'DECLARATION', {
          message: 'A rule method did not survive declaration preparation.',
          at: rule.position,
        })
      }
      const prepared = checked(issues, () =>
        scanHandler(mixin, rule, { member, bindings }),
      )
      if (!validateOnly && prepared !== undefined) {
        rule.handler = prepared
      }
    }
  }
  if (issues.length > EMPTY_COUNT) {
    throw new MixinError(issues)
  }
}
function stripDsl(node: Class): void {
  node.decorators = []
  for (const member of node.body.body) {
    if (methodMember(member) || fieldMember(member)) {
      member.decorators = []
    }
  }
}
function collectModule(
  input: PluginInput,
  site: ErrorSite,
): MixinDeclaration[] {
  const bindings = makeBindingsSnapshot(input.program, input.semantic)
  const reader = makeDeclarationReader(site, bindings)
  const collected: MixinDeclaration[] = []
  const issues: MixinIssue[] = []
  for (const item of input.program.body) {
    checked(issues, () => {
      if (item.type === 'ImportDeclaration') {
        verifyMixinImport(reader, item)
        return
      }
      if (
        item.type === 'ExportNamedDeclaration'
        && (item.exportKind === 'type'
          || (item.declaration === ESTREE_NULL
            && item.source === ESTREE_NULL
            && item.attributes.length === EMPTY_COUNT))
      ) {
        return
      }
      const node = declaration(item)
      if (node !== undefined && isTypeDeclaration(node)) {
        return
      }
      if (
        node?.type !== 'ClassDeclaration'
        || item.type === 'ExportDefaultDeclaration'
      ) {
        reader.bad(
          'Mixin modules may only contain imports, named Mixin classes, and erasable type declarations.',
          item,
        )
        return
      }
      const mixin = decodeMixin(node, site, bindings)
      captureClass(mixin, node, { bindings, validateOnly: true })
      stripDsl(node)
      collected.push(mixin)
    })
  }
  if (issues.length > EMPTY_COUNT) {
    throw new MixinError(issues)
  }
  if (collected.length === EMPTY_COUNT) {
    reader.bad('Source does not declare any Mixins.')
  }
  return collected
}
function captureModule(
  input: PluginInput,
  collected: readonly MixinDeclaration[],
): void {
  const bindings = makeBindingsSnapshot(input.program, input.semantic)
  const classes = input.program.body.map(declaration)
  for (const mixin of collected) {
    const node = classes.find(
      (item) =>
        item?.type === 'ClassDeclaration'
        && item.id?.name === mixin.name
        && item.start === mixin.source.range?.start,
    )
    if (node?.type !== 'ClassDeclaration') {
      fail({ phase: 'load', source: mixin.source }, 'DECLARATION', {
        message: 'Mixin class did not survive declaration preparation.',
      })
    }
    captureClass(mixin, node, { bindings, validateOnly: false })
  }
}
function javascriptPlugin(
  name: string,
  run: (input: PluginInput) => PluginOutput,
): TransformPlugin {
  return { kind: 'js', name, run }
}
function wrappedMixinError(error: unknown): MixinError | undefined {
  const seen = new Set<Error>()
  let cause = error
  while (cause instanceof Error && !seen.has(cause)) {
    if (cause instanceof MixinError) {
      return cause
    }
    seen.add(cause)
    const { cause: inner } = cause
    cause = inner
  }
  return undefined
}
function sourceFailure(
  source: MixinLocation,
  message: string,
  cause?: unknown,
): MixinError {
  return new MixinError([{ code: 'SOURCE', phase: 'load', source, message }], {
    cause,
  })
}
async function prepareSource(
  source: MixinLocation,
  code: string,
): Promise<readonly MixinDeclaration[]> {
  let collected: MixinDeclaration[] | undefined = undefined
  let captured = false
  const plugins = [
    javascriptPlugin('mixin-js:declarations', (input) => {
      collected = collectModule(input, { phase: 'load', source })
      return { program: input.program }
    }),
  ]
  if (isTypeScript(source.id)) {
    plugins.push(oxc_transform_typescript())
  }
  plugins.push(
    javascriptPlugin('mixin-js:handlers', (input) => {
      if (collected === undefined) {
        throw sourceFailure(source, 'Missing extracted Mixin declarations.')
      }
      captureModule(input, collected)
      captured = true
      return {}
    }),
  )
  try {
    const result = await transform(source.id, code, {
      sourceType: 'module',
      plugins,
    })
    const errors = result.errors.filter(
      (diagnostic) => diagnostic.severity === 'Error',
    )
    if (errors.length > EMPTY_COUNT) {
      throw new MixinError(
        errors.map(({ labels: [label], message }): MixinIssue => ({
          code: 'SOURCE',
          phase: 'load',
          source: ((): MixinLocation => {
            if (label === undefined) {
              return source
            }
            return { ...source, range: range(label) }
          })(),
          message,
        })),
      )
    }
  } catch (error) {
    throw (
      wrappedMixinError(error)
      ?? sourceFailure(
        source,
        'Oxc could not prepare this declaration source.',
        error,
      )
    )
  }
  if (collected === undefined || !captured) {
    throw sourceFailure(source, 'Oxc did not produce a prepared declaration.')
  }
  return collected
}

interface SourceInput {
  readonly source: MixinLocation
  readonly code: string | undefined
  readonly url: URL | undefined
}
function copySources(
  sources: readonly MixinSource[],
  read: SourceReader | undefined,
): SourceInput[] {
  const ids = new Set<string>()
  return Array.from(sources, ({ id, url, code }) => {
    const source = { id }
    if (!validModule(id)) {
      throw sourceFailure(
        source,
        'Source ID must be a root-relative POSIX .js, .mjs, .ts, or .mts path.',
      )
    }
    if (ids.has(id)) {
      throw sourceFailure(source, 'Duplicate declaration source ID.')
    }
    ids.add(id)
    if (typeof code === 'string' && url === undefined) {
      return { source, code, url: undefined }
    }
    if (!(url instanceof URL) || code !== undefined) {
      throw sourceFailure(source, 'Provide exactly one source string or URL.')
    }
    const copy = new URL(url.href)
    const located = { id, url: copy.href }
    if (read === undefined) {
      throw sourceFailure(
        located,
        'A URL declaration needs an explicit source reader.',
      )
    }
    return { source: located, code: undefined, url: copy }
  })
}
function checkAbort(
  source: MixinLocation,
  signal: AbortSignal | undefined,
): void {
  if (signal?.aborted === true) {
    throw sourceFailure(source, 'Mixin loading was aborted.', signal.reason)
  }
}
async function readSource(
  entry: SourceInput,
  options: LoadOptions,
): Promise<string> {
  const { source, code, url } = entry
  if (code !== undefined) {
    return code
  }
  if (url === undefined || options.read === undefined) {
    throw sourceFailure(source, 'Missing explicit source reader.')
  }
  try {
    const value = await options.read(url, options.signal)
    if (typeof value !== 'string') {
      throw new TypeError('The reader must return source text.')
    }
    return value
  } catch (error) {
    throw sourceFailure(source, 'The declaration reader failed.', error)
  }
}
const loadedRules = new WeakMap<
  object,
  ReadonlyMap<string, readonly MixinDeclaration[]>
>()

async function collectManifest(
  entries: Iterator<SourceInput, undefined>,
  options: LoadOptions,
  grouped: Map<string, MixinDeclaration[]>,
): Promise<void> {
  const next = entries.next()
  if (next.done === true) {
    return
  }
  const entry = next.value
  checkAbort(entry.source, options.signal)
  const code = await readSource(entry, options)
  checkAbort(entry.source, options.signal)
  const mixins = await prepareSource(entry.source, code)
  checkAbort(entry.source, options.signal)
  for (const mixin of mixins) {
    const list = grouped.get(mixin.module)
    if (list === undefined) {
      grouped.set(mixin.module, [mixin])
    } else {
      list.push(mixin)
    }
  }
  await collectManifest(entries, options, grouped)
}

/** Load declarations without executing them, or reading any target source. */
async function loadMixins(
  sources: readonly MixinSource[],
  options: LoadOptions = {},
): Promise<LoadedMixins> {
  const host = { ...options }
  checkAbort({ id: sources[FIRST_INDEX]?.id ?? '<manifest>' }, host.signal)
  const manifest = copySources(sources, host.read)
  const grouped = new Map<string, MixinDeclaration[]>()
  await collectManifest(manifest.values(), host, grouped)
  const loaded: LoadedMixins = {
    targetModules: Object.freeze([...grouped.keys()]),
    [loadedBrand]: true,
  }
  Object.defineProperty(loaded, loadedBrand, { enumerable: false })
  Object.freeze(loaded)
  // Stable sorting retains source and class order for equal priorities.
  for (const list of grouped.values()) {
    list.sort((left, right) => right.priority - left.priority)
  }
  loadedRules.set(loaded, grouped)
  return loaded
}

type BindingKind = 'param' | 'catch' | 'var' | 'let' | 'const' | 'other'
interface LocalBinding {
  readonly name: NameSpan
  readonly where: Site
  readonly kind: BindingKind
  readonly owner: Node | undefined
  readonly simple: boolean
}
type BindName = (name: NameSpan) => void
function bindPattern(pattern: Node | null | undefined, use: BindName): void {
  if (pattern?.type === 'Identifier') {
    use(pattern)
    return
  }
  if (pattern?.type === 'RestElement') {
    bindPattern(pattern.argument, use)
    return
  }
  if (pattern?.type === 'AssignmentPattern') {
    bindPattern(pattern.left, use)
    return
  }
  if (pattern?.type === 'ArrayPattern') {
    for (const item of pattern.elements) {
      bindPattern(item, use)
    }
    return
  }
  if (pattern?.type === 'ObjectPattern') {
    for (const item of pattern.properties) {
      if (item.type === 'RestElement') {
        bindPattern(item.argument, use)
      } else {
        bindPattern(item.value, use)
      }
    }
    return
  }
  if (pattern?.type === 'TSParameterProperty') {
    bindPattern(pattern.parameter, use)
  }
}
function varScope(node: Node): boolean {
  return (
    node.type === 'Program' || node.type === 'StaticBlock' || isFunction(node)
  )
}
function lexicalScope(node: Node, through?: string): boolean {
  return (
    varScope(node)
    || isClass(node)
    || node.type === 'BlockStatement'
    || node.type === 'CatchClause'
    || (node.type === 'SwitchStatement' && through !== 'discriminant')
    || node.type === 'ForStatement'
    || node.type === 'ForInStatement'
    || node.type === 'ForOfStatement'
    || node.type === 'TSModuleBlock'
  )
}
function scopeFrom(loc: Site, isVar: boolean): Site {
  for (let child = loc; child.up !== undefined; child = child.up) {
    const { up } = child
    if (
      (() => {
        if (isVar) {
          return varScope(up.node)
        }
        return lexicalScope(up.node, child.field)
      })()
    ) {
      return up
    }
  }
  throw new Error('No containing AST scope')
}
interface TargetIndex {
  readonly sites: ReadonlyMap<Node, Site>
  readonly snapshot: BindingsSnapshot
  readonly program: Program
  readonly site: (node: Node) => Site
  readonly lookup: (name: string, position: Site) => LocalBinding | undefined
}
type AddBinding = (
  scope: Site,
  where: Site,
  config: { pattern: Node | null | undefined; kind: BindingKind },
) => void

function indexNonFunction(loc: Site, add: AddBinding): void {
  const { node } = loc
  if (node.type === 'VariableDeclaration') {
    if (node.declare === true) {
      return
    }
    const scope = scopeFrom(loc, node.kind === 'var')
    const kind = ((): 'other' | 'var' | 'let' | 'const' => {
      if (node.kind === 'using' || node.kind === 'await using') {
        return 'other'
      }
      return node.kind
    })()
    for (const item of node.declarations) {
      add(scope, loc, { pattern: item.id, kind })
    }
    return
  }
  if (node.type === 'CatchClause') {
    add(loc, loc, { pattern: node.param, kind: 'catch' })
    return
  }
  if (node.type === 'ImportDeclaration') {
    if (node.importKind !== 'type') {
      for (const item of node.specifiers) {
        if (item.type !== 'ImportSpecifier' || item.importKind !== 'type') {
          add(scopeFrom(loc, false), loc, {
            pattern: item.local,
            kind: 'other',
          })
        }
      }
    }
    return
  }
  if (
    node.type === 'TSEnumDeclaration'
    || node.type === 'TSModuleDeclaration'
  ) {
    if (!node.declare) {
      add(scopeFrom(loc, false), loc, {
        pattern: node.id,
        kind: 'other',
      })
    }
    return
  }
  if (node.type === 'TSImportEqualsDeclaration' && node.importKind !== 'type') {
    add(scopeFrom(loc, false), loc, { pattern: node.id, kind: 'other' })
  }
}

function indexDeclaration(loc: Site, add: AddBinding): void {
  const { node } = loc
  if (isFunction(node)) {
    if (
      node.type === 'FunctionDeclaration'
      && node.declare !== true
      && node.body !== ESTREE_NULL
    ) {
      add(scopeFrom(loc, false), loc, {
        pattern: node.id,
        kind: 'other',
      })
    }
    if (node.type === 'FunctionExpression') {
      add(loc, loc, { pattern: node.id, kind: 'other' })
    }
    for (const param of node.params) {
      if (param.type !== 'Identifier' || param.name !== 'this') {
        add(loc, loc, { pattern: param, kind: 'param' })
      }
    }
  } else if (isClass(node)) {
    if (node.type === 'ClassDeclaration' && node.declare !== true) {
      add(scopeFrom(loc, false), loc, {
        pattern: node.id,
        kind: 'other',
      })
    }
    add(loc, loc, { pattern: node.id, kind: 'other' })
  } else {
    indexNonFunction(loc, add)
  }
}

function makeTargetIndex(
  program: Program,
  semantic: SemanticSnapshot,
): TargetIndex {
  const stateScope = new Map<Node, Map<string, LocalBinding>>()
  const stateSites = new Map<Node, Site>()

  const stateSnapshot = makeBindingsSnapshot(program, semantic)
  function site(node: Node): Site {
    const loc = stateSites.get(node)
    if (loc === undefined) {
      throw new Error('AST location is not in the target index')
    }
    return loc
  }
  function add(
    scope: Site,
    where: Site,
    config: { pattern: Node | null | undefined; kind: BindingKind },
  ): void {
    const { pattern, kind } = config

    let bindings = stateScope.get(scope.node)
    if (bindings === undefined) {
      bindings = new Map<string, LocalBinding>()
      stateScope.set(scope.node, bindings)
    }
    const into = bindings
    const owner = ((): Node | undefined => {
      if (isFunction(scope.node)) {
        return scope.node
      }
      return enclosingFunction(scope)
    })()
    const simple = pattern?.type === 'Identifier'
    bindPattern(pattern, (name) => {
      if (!into.has(name.name) || kind !== 'var') {
        into.set(name.name, { name, where, kind, owner, simple })
      }
    })
  }

  function lookup(name: string, position: Site): LocalBinding | undefined {
    let through: string | undefined = undefined
    for (
      let loc: Site | undefined = position;
      loc !== undefined;
      loc = loc.up
    ) {
      if (lexicalScope(loc.node, through)) {
        const found = stateScope.get(loc.node)?.get(name)
        if (found !== undefined) {
          return found
        }
      }
      through = loc.field
    }
    return undefined
  }
  walk(program, (loc) => {
    stateSites.set(loc.node, loc)
    indexDeclaration(loc, add)
  })
  return {
    sites: stateSites,
    snapshot: stateSnapshot,
    program,
    site,
    lookup,
  }
}
interface Position {
  readonly site: Site
  readonly slot?: number
}
function childIn(loc: Site, ancestor: Node): Site | undefined {
  for (let part: Site | undefined = loc; part !== undefined; part = part.up) {
    if (part.up?.node === ancestor) {
      return part
    }
  }
  return undefined
}
function initialized(binding: LocalBinding, position: Position): boolean {
  const { where, kind } = binding
  if (kind === 'param' || kind === 'var') {
    return true
  }
  if (kind === 'catch') {
    return childIn(position.site, where.node)?.field === 'body'
  }
  if (kind !== 'let' && kind !== 'const') {
    return false
  }
  const parent = where.up?.node
  if (parent === undefined) {
    return false
  }
  if (where.field === 'left' || where.field === 'init') {
    return childIn(position.site, parent)?.field === 'body'
  }
  if (where.index === undefined) {
    return false
  }
  // A switch branch may be entered without running an earlier case's declaration.
  if (position.site.node === parent && position.slot !== undefined) {
    return position.slot > where.index
  }
  const part = childIn(position.site, parent)
  return (
    part?.field === where.field
    && part?.index !== undefined
    && part.index > where.index
  )
}
function targetLocation(id: string, node?: Range): MixinLocation {
  if (node === undefined) {
    return { id }
  }
  return { id, range: range(node) }
}
function ruleSite(
  mixin: MixinDeclaration,
  rule: Rule,
  config: {
    target?: Range | undefined
    selection?: Selector | undefined
    slice?: SliceSpec | undefined
  } = {},
): ErrorSite {
  const { target, selection, slice } = config

  return {
    phase: 'weave',
    source: { ...mixin.source, range: rule.position },
    details: {
      rule: rule.tag,
      target: targetLocation(mixin.module, target),
      ...(() => {
        if (selection?.id === undefined) {
          return {}
        }
        return { pointId: selection.id }
      })(),
      ...(() => {
        if (slice?.id === undefined) {
          return {}
        }
        return { sliceId: slice.id }
      })(),
    },
  }
}
function capturedLocals(
  index: TargetIndex,
  fn: BodyFunction,
  config: { rule: InjectorRule; position: Position; site: ErrorSite },
): ReadonlyMap<string, string> {
  const { rule, position, site } = config

  for (const [alias, name] of rule.locals) {
    const candidate = index.lookup(name, position.site)
    if (candidate?.owner !== fn || !initialized(candidate, position)) {
      fail(site, 'BINDING', {
        message: `Cannot capture ${name} as ${alias}: the target binding is not a definitely initialized local here.`,
        at: undefined,
        details: {
          capture: name,
          ...((): { related?: never } | { related: MixinLocation[] } => {
            if (candidate === undefined) {
              return {}
            }
            return {
              related: [
                targetLocation(site.details?.target?.id ?? '', candidate.name),
              ],
            }
          })(),
        },
      })
    }
  }
  return rule.locals
}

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
interface TargetClass {
  readonly node: Class
  readonly original: readonly ClassMember[]
  readonly generated: MethodDefinition[]
}
interface TargetFunction {
  readonly node: BodyFunction
  readonly owner: TargetClass | undefined
  readonly method: MethodDefinition | undefined
  readonly bodySite: Site
  readonly nodes: readonly Site[]
  readonly entry: number
  readonly temps: string[]
  readonly points: Map<Node | 'HEAD' | 'TAIL', CallbackPoint>
  entryArgs?: string
  overwrite?: ErrorSite
  injection?: ErrorSite
}
interface CallbackPoint {
  readonly anchor: Anchor
  readonly callbacks: Callback[]
  readonly position: Position
  readonly returnValue: string | undefined
}
interface Callback {
  readonly handler: PreparedHandler
  readonly locals: ReadonlyMap<string, string>
  readonly pointId: string | undefined
  readonly body: Statement[]
}
function runtimeSite({ node, field }: Site): boolean {
  return (
    !isFunction(node)
    && !isClass(node)
    && !isTypeDeclaration(node)
    && node.type !== 'Decorator'
    && field !== 'typeAnnotation'
    && field !== 'typeArguments'
    && field !== 'typeParameters'
    && field !== 'implements'
    && field !== 'returnType'
  )
}
function targetFunction(
  node: BodyFunction,
  index: TargetIndex,
  config: {
    owner?: TargetClass | undefined
    method?: MethodDefinition | undefined
  } = {},
): TargetFunction {
  const { owner, method } = config

  const bodySite = index.site(node.body)
  const nodes: Site[] = []
  visitSite(bodySite, (loc) => {
    if (!runtimeSite(loc)) {
      return false
    }
    nodes.push(loc)
    return true
  })
  return {
    node,
    owner,
    method,
    bodySite,
    nodes,
    entry: directiveCount(node.body),
    temps: [],
    points: new Map(),
  }
}
function memberName(
  member: ClassMember,
  includeComputed = false,
): string | undefined {
  if (!('key' in member)) {
    return undefined
  }
  if (member.computed) {
    if (includeComputed && member.key.type === 'Literal') {
      return namedKey(member.key)
    }
    return undefined
  }
  const name = namedKey(member.key)
  if (
    name?.startsWith('#') === true
    && member.key.type !== 'PrivateIdentifier'
  ) {
    return undefined
  }
  return name
}
function offersMethod(
  member: ClassMember,
  key: MethodKey,
): member is MethodDefinition & { value: BodyFunction } {
  return (
    hasBody(member)
    && !member.computed
    && member.static === key.static
    && member.kind === key.kind
    && memberName(member) === key.name
  )
}

function moduleFunctions(index: TargetIndex, name: string): BodyFunction[] {
  return index.program.body
    .map(declaration)
    .filter(
      (node): node is BodyFunction =>
        node?.type === 'FunctionDeclaration'
        && node.id?.name === name
        && hasFunctionBody(node)
        && node.declare !== true,
    )
}
function moduleClasses(index: TargetIndex, name: string): Class[] {
  return index.program.body
    .map(declaration)
    .filter(
      (node): node is Class =>
        node?.type === 'ClassDeclaration'
        && node.id?.name === name
        && node.declare !== true,
    )
}

type ReturnNode = Extract<Statement, { type: 'ReturnStatement' }>
type Anchor = { readonly site: Site; readonly offset: number } & (
  | { readonly kind: 'HEAD' | 'TAIL' }
  | { readonly kind: 'RETURN'; readonly node: ReturnNode }
  | { readonly kind: 'INVOKE'; readonly node: CallExpression }
  | {
      readonly kind: 'LOCAL'
      readonly node: Expression
      readonly binding: LocalBinding
    }
  | { readonly kind: 'CONSTANT'; readonly node: Expression }
)
function matchesReceiver(
  callee: Expression,
  selector: Extract<CalleeSelector, { readonly receiver: string }>,
  { index, loc }: { index: TargetIndex; loc: Site },
): boolean {
  if (
    callee.type !== 'MemberExpression'
    || callee.computed
    || callee.optional
    || namedKey(callee.property) !== selector.member
  ) {
    return false
  }
  const receiver = runtimeExpression(callee.object)
  if (selector.receiver === 'this') {
    return receiver.type === 'ThisExpression'
  }
  return (
    receiver.type === 'Identifier'
    && receiver.name === 'globalThis'
    && index.lookup(receiver.name, loc) === undefined
  )
}
function matchingCallee(
  node: CallExpression,
  selector: CalleeSelector,
  config: { index: TargetIndex; loc: Site },
): boolean {
  const { index, loc } = config

  const callee = runtimeExpression(node.callee)
  const bindings = index.snapshot
  if (node.optional) {
    return false
  }
  if ('receiver' in selector) {
    return matchesReceiver(callee, selector, config)
  }
  if (callee.type !== 'Identifier' || isDirectEval(node, bindings)) {
    return false
  }
  if ('from' in selector) {
    const imported = bindings.imported(callee)
    return (
      imported !== undefined
      && imported.kind !== 'namespace'
      && imported.name === selector.name
      && imported.declaration.source.value === selector.from
    )
  }
  const binding = index.lookup(callee.name, loc)
  if ('global' in selector) {
    return callee.name === selector.global && binding === undefined
  }
  const symbol = bindings.symbol(callee)
  return (
    callee.name === selector.function
    && binding?.where.node.type === 'FunctionDeclaration'
    && binding.owner === undefined
    && symbol?.range.start === binding.name.start
  )
}
interface LocalSearch {
  readonly fn: BodyFunction
  readonly index: TargetIndex
}
function localInitializer(
  loc: Site,
  name: string,
  { fn, index }: LocalSearch,
): Anchor | undefined {
  const { node } = loc
  if (
    node.type !== 'VariableDeclarator'
    || node.id.type !== 'Identifier'
    || node.id.name !== name
    || node.init === ESTREE_NULL
  ) {
    return undefined
  }
  const binding = index.lookup(name, loc)
  if (
    binding?.owner !== fn
    || (binding.kind !== 'let' && binding.kind !== 'const')
    || binding.name.start !== node.id.start
  ) {
    return undefined
  }
  return {
    kind: 'LOCAL',
    node: node.init,
    binding,
    offset: node.init.start,
    site: index.site(node.init),
  }
}
function localAssignment(
  loc: Site,
  name: string,
  { fn, index }: LocalSearch,
): Anchor | undefined {
  const { node } = loc
  if (
    node.type !== 'AssignmentExpression'
    || node.operator !== '='
    || node.left.type !== 'Identifier'
    || node.left.name !== name
  ) {
    return undefined
  }
  const binding = index.lookup(name, loc)
  const symbol = index.snapshot.symbol(node.left)
  if (
    binding?.owner !== fn
    || binding.kind !== 'let'
    || !binding.simple
    || symbol?.range.start !== binding.name.start
  ) {
    return undefined
  }
  return {
    kind: 'LOCAL',
    node: node.right,
    binding,
    offset: node.right.start,
    site: index.site(node.right),
  }
}
function localCandidate(
  loc: Site,
  point: Extract<Selector, { kind: 'LOCAL' }>,
  config: LocalSearch,
): Anchor | undefined {
  if (point.write === 'INIT') {
    return localInitializer(loc, point.name, config)
  }
  return localAssignment(loc, point.name, config)
}
function constantValuePosition(loc: Site): boolean {
  for (let item: Site | undefined = loc; item !== undefined; item = item.up) {
    const parent = item.up?.node
    if (parent === undefined || isFunction(parent)) {
      break
    }
    if (
      item.field === 'key'
      || (item.field === 'property' && parent.type === 'MemberExpression')
    ) {
      return false
    }
    if (
      parent.type === 'ExpressionStatement'
      && typeof parent.directive === 'string'
    ) {
      return false
    }
  }
  const outer = skipParens(loc).up?.node
  return !(
    outer?.type === 'UnaryExpression'
    && outer.operator === '-'
    && literalValue(outer) !== undefined
  )
}
function candidates(
  fn: TargetFunction,
  point: Selector,
  index: TargetIndex,
): Anchor[] {
  if (point.kind === 'HEAD' || point.kind === 'TAIL') {
    return [
      {
        kind: point.kind,
        offset: (() => {
          if (point.kind === 'HEAD') {
            return -Infinity
          }
          return Infinity
        })(),
        site: fn.bodySite,
      },
    ]
  }
  const found: Anchor[] = []
  for (const loc of fn.nodes) {
    const { node } = loc
    if (point.kind === 'RETURN' && node.type === 'ReturnStatement') {
      found.push({ kind: 'RETURN', node, offset: node.start, site: loc })
    }
    if (
      point.kind === 'INVOKE'
      && node.type === 'CallExpression'
      && matchingCallee(node, point.callee, { index, loc })
    ) {
      found.push({ kind: 'INVOKE', node, offset: node.start, site: loc })
    }
    if (point.kind === 'LOCAL') {
      const candidate = localCandidate(loc, point, { fn: fn.node, index })
      if (candidate !== undefined) {
        found.push(candidate)
      }
    }
    if (
      point.kind === 'CONSTANT'
      && (node.type === 'Literal' || node.type === 'UnaryExpression')
      && Object.is(literalValue(node), point.value)
      && constantValuePosition(loc)
    ) {
      found.push({ kind: 'CONSTANT', node, offset: node.start, site: loc })
    }
  }
  return found.toSorted((left, right) => left.offset - right.offset)
}
interface Selected {
  readonly selector: Selector
  readonly anchor: Anchor
  readonly error: ErrorSite
}
interface SliceLimits {
  readonly start: number
  readonly end: number
}
interface Search {
  readonly index: TargetIndex
  readonly fn: TargetFunction
  readonly rule: InjectorRule
  readonly mixin: MixinDeclaration
}
function withOrdinal(
  items: Anchor[],
  point: Selector,
  error: ErrorSite,
): Anchor[] {
  if (
    new Set(
      items.flatMap((item) =>
        ((): LocalBinding[] => {
          if (item.kind === 'LOCAL') {
            return [item.binding]
          }
          return []
        })(),
      ),
    ).size > SINGLE_ENTRY
  ) {
    fail(error, 'TARGET', {
      message: 'The range contains more than one matching local binding.',
      at: point,
    })
  }
  if (point.ordinal === undefined) {
    return items
  }
  const match = items[point.ordinal]
  if (match === undefined) {
    return []
  }
  return [match]
}
function resolveBoundary(
  search: Search,
  slice: SliceSpec,
  config: { boundary: 'from' | 'to'; selecting: Selector },
): number {
  const { boundary, selecting } = config

  const point = slice[boundary]
  if (point === undefined) {
    return (() => {
      if (boundary === 'from') {
        return -Infinity
      }
      return Infinity
    })()
  }
  const site = ruleSite(search.mixin, search.rule, {
    target: search.fn.node.body,
    selection: selecting,
    slice,
  })
  const error = { ...site, details: { ...site.details, boundary } }
  const found = withOrdinal(
    candidates(search.fn, point, search.index),
    point,
    error,
  )
  const [match] = found
  if (match === undefined || found.length !== SINGLE_ENTRY) {
    fail(error, 'MATCH_COUNT', {
      message: `Slice ${boundary} must match exactly one original anchor.`,
      at: point,
      details: { expect: 1, actual: found.length },
    })
  }
  return match.offset
}
function limitsFor(
  search: Search,
  slice: SliceSpec,
  config: { selector: Selector; cache: Map<SliceSpec, SliceLimits> },
): SliceLimits {
  const { selector, cache } = config

  const cached = cache.get(slice)
  if (cached !== undefined) {
    return cached
  }
  const start = resolveBoundary(search, slice, {
    boundary: 'from',
    selecting: selector,
  })
  const end = resolveBoundary(search, slice, {
    boundary: 'to',
    selecting: selector,
  })
  if (start > end) {
    fail(
      ruleSite(search.mixin, search.rule, {
        target: search.fn.node.body,
        selection: selector,
        slice,
      }),
      'UNSUPPORTED',
      { message: 'Slice starts after its end.', at: slice },
    )
  }
  const limits = { start, end }
  cache.set(slice, limits)
  return limits
}
function matchCount(
  mixin: MixinDeclaration,
  rule: InjectorRule,
  config: { count: number; target?: Range | undefined },
): void {
  const { count, target } = config

  const selector = ((): Selector | undefined => {
    if (rule.selectors.length === SINGLE_ENTRY) {
      return rule.selectors[FIRST_INDEX]
    }
    return undefined
  })()
  if (
    count < rule.require
    || (rule.expect !== undefined && count !== rule.expect)
  ) {
    fail(
      ruleSite(mixin, rule, {
        target,
        selection: selector,
        slice: ((): SliceSpec | undefined => {
          if (selector === undefined) {
            return undefined
          }
          return rule.slices.get(selector.slice)
        })(),
      }),
      'MATCH_COUNT',
      {
        message: `Found ${count} injection points for ${rule.name}.`,
        at: undefined,
        details: {
          require: rule.require,
          actual: count,
          ...((): { expect?: never } | { expect: number } => {
            if (rule.expect === undefined) {
              return {}
            }
            return { expect: rule.expect }
          })(),
        },
      },
    )
  }
}
function selectPoints(search: Search): Selected[] {
  const { fn, rule, mixin, index } = search
  const cache = new Map<SliceSpec, SliceLimits>()
  const selected: Selected[] = []
  const seen = new Map<PointKind, Set<Node>>()
  for (const selector of rule.selectors) {
    const slice = rule.slices.get(selector.slice)
    const limits = ((): SliceLimits | undefined => {
      if (slice === undefined) {
        return undefined
      }
      return limitsFor(search, slice, { selector, cache })
    })()
    const all = candidates(fn, selector, index).filter(
      (item) =>
        limits === undefined
        || (item.offset >= limits.start && item.offset <= limits.end),
    )
    const picked = withOrdinal(
      all,
      selector,
      ruleSite(mixin, rule, {
        target: fn.node.body,
        selection: selector,
        slice,
      }),
    )
    const seenKind = seen.get(selector.kind) ?? new Set<Node>()
    for (const anchor of picked) {
      const error = ruleSite(mixin, rule, {
        target: anchor.site.node,
        selection: selector,
        slice,
      })
      if (seenKind.has(anchor.site.node)) {
        fail(error, 'CONFLICT', {
          message:
            'Two selectors in this rule choose the same original anchor.',
          at: selector,
        })
      }
      seenKind.add(anchor.site.node)
      selected.push({ selector, anchor, error })
    }
    seen.set(selector.kind, seenKind)
  }
  matchCount(mixin, rule, { count: selected.length, target: fn.node })
  return selected
}
interface FreshNames {
  readonly reserve: (root: Node) => void
  readonly next: (hint: string) => string
}
function makeFreshNames(): FreshNames {
  let stateNext = 0
  const stateUsed = new Set<string>()
  function reserve(root: Node): void {
    walk(root, ({ node }) => {
      if (node.type === 'Identifier' || node.type === 'PrivateIdentifier') {
        stateUsed.add(node.name)
      }
    })
  }
  function next(hint: string): string {
    let name = `__mixin_${hint}_${stateNext}`
    stateNext += NEXT
    while (stateUsed.has(name)) {
      name = `__mixin_${hint}_${stateNext}`
      stateNext += NEXT
    }
    stateUsed.add(name)
    return name
  }
  return { reserve, next }
}
function walkRelativeImport(
  specifier: string,
  source: string,
  site: ErrorSite,
): string[] {
  const destination = source.split('/').slice(FIRST_INDEX, DIRECTORY_END)
  for (const step of specifier.split('/')) {
    if (!(step === '' || step === '.')) {
      if (step !== '..') {
        destination.push(step)
      } else if (destination.pop() === undefined) {
        fail(site, 'BINDING', {
          message: `Import ${specifier} escapes the logical root.`,
        })
      }
    }
  }
  return destination
}
function relativeSpecifier(
  base: readonly string[],
  destination: readonly string[],
): string {
  let common = 0
  while (
    common < Math.min(base.length, destination.length)
    && base[common] === destination[common]
  ) {
    common += NEXT
  }
  const relative = destination.slice(common).join('/')
  if (base.length === common) {
    return `./${relative}`
  }
  return `${'../'.repeat(base.length - common)}${relative}`
}
function rebaseImport(
  specifier: string,
  source: string,
  config: { target: string; site: ErrorSite },
): string {
  const { target, site } = config

  if (
    specifier === ''
    || /[:\\]/u.test(specifier)
    || hasControlCharacter(specifier)
    || specifier.startsWith('/')
    || /%(?:2e|2f|5c)/iu.test(specifier)
  ) {
    fail(site, 'BINDING', {
      message: `Cannot migrate import ${specifier}: use a bare or project-relative specifier.`,
    })
  }
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
    if (specifier === '.' || specifier === '..') {
      fail(site, 'BINDING', {
        message: 'Relative imports must name a dependency.',
      })
    }
    return specifier
  }
  if (/[?#]/u.test(specifier)) {
    fail(site, 'BINDING', {
      message: 'Relative imports cannot have a query or fragment.',
    })
  }
  const destination = walkRelativeImport(specifier, source, site)
  if (destination.length === EMPTY_COUNT || destination.join('/') === target) {
    fail(site, 'BINDING', {
      message: `Import ${specifier} resolves to the logical root or to the target itself.`,
    })
  }
  const base = target.split('/').slice(FIRST_INDEX, DIRECTORY_END)
  return relativeSpecifier(base, destination)
}
function namedSpecifier(
  name: string,
  local: IdentifierReference,
): ImportDeclaration['specifiers'][number] {
  let imported: IdentifierReference | StringLiteral = stringNode(name)
  if (IDENTIFIER_NAME.test(name)) {
    imported = identifier(name)
  }
  return createNode('ImportSpecifier', { imported, local })
}
function migratedSpecifier(
  kind: ValueImport['kind'],
  name: string,
  local: IdentifierReference,
): ImportDeclaration['specifiers'][number] {
  if (kind === 'namespace') {
    return createNode('ImportNamespaceSpecifier', { local })
  }
  if (kind === 'default') {
    return createNode('ImportDefaultSpecifier', { local })
  }
  return namedSpecifier(name, local)
}
interface ImportPlan {
  readonly additions: readonly ImportDeclaration[]
  readonly alias: (
    imported: ValueImport,
    mixin: MixinDeclaration,
    site: ErrorSite,
  ) => string
}
function makeImportPlan(names: FreshNames): ImportPlan {
  const stateAdditions: ImportDeclaration[] = []
  const stateAliases = new Map<string, string>()
  const stateNames = names
  function alias(
    imported: ValueImport,
    mixin: MixinDeclaration,
    site: ErrorSite,
  ): string {
    const { declaration: from, name, kind } = imported
    if (from.attributes.length > EMPTY_COUNT || exists(from.phase)) {
      fail(site, 'BINDING', {
        message: 'Imports with attributes or phases cannot be migrated.',
        at: from,
      })
    }
    const specifier = rebaseImport(from.source.value, mixin.source.id, {
      target: mixin.module,
      site: { ...site, source: { ...site.source, range: range(from.source) } },
    })
    const key = JSON.stringify([specifier, kind, name])
    const cached = stateAliases.get(key)
    if (cached !== undefined) {
      return cached
    }
    const existingAlias = stateNames.next('import')
    const local = identifier(existingAlias)
    const spec = migratedSpecifier(kind, name, local)
    stateAdditions.push(
      createNode('ImportDeclaration', {
        source: stringNode(specifier),
        specifiers: [spec],
        phase: ESTREE_NULL,
        attributes: [],
      }),
    )
    stateAliases.set(key, existingAlias)
    return existingAlias
  }
  return { additions: stateAdditions, alias }
}
interface MemberBinding {
  readonly name: string
  readonly readonly: boolean
  readonly original?: Range
}
type MemberBindings = ReadonlyMap<string, MemberBinding>
function memberKey(isStatic: boolean, name: string): string {
  return `${isStatic}:${name}`
}
function readHandler(mixin: MixinDeclaration, rule: Rule): PreparedHandler {
  if (rule.handler === undefined) {
    fail(ruleSite(mixin, rule), 'DECLARATION', {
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
  readonly mixin: MixinDeclaration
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
      options.imports.alias(imported, options.mixin, options.error),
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
interface ModulePlan {
  readonly index: TargetIndex
  readonly names: FreshNames
  readonly imports: ImportPlan
  readonly edits: ExpressionPlan
  readonly functions: Map<Node, TargetFunction>
  readonly classes: Map<Class, TargetClass>
  readonly overwrites: Map<TargetFunction, BodyFunction['body']>
}
function planFunction(
  plan: ModulePlan,
  node: BodyFunction,
  config: {
    owner?: TargetClass | undefined
    method?: MethodDefinition | undefined
  } = {},
): TargetFunction {
  const { owner, method } = config

  let fn = plan.functions.get(node.body)
  if (fn === undefined) {
    fn = targetFunction(node, plan.index, { owner, method })
    plan.functions.set(node.body, fn)
  }
  return fn
}
function getTargetClass(
  plan: ModulePlan,
  mixin: MixinDeclaration,
): TargetClass | undefined {
  const classes = moduleClasses(plan.index, mixin.target.name)
  const [node] = classes
  if (classes.length > SINGLE_ENTRY) {
    fail(
      {
        phase: 'weave',
        source: mixin.source,
        ...(():
          | { details?: never }
          | { details: { target: MixinLocation } } => {
          if (node === undefined) {
            return {}
          }
          return { details: { target: targetLocation(mixin.module, node) } }
        })(),
      },
      'TARGET',
      { message: `More than one target class named ${mixin.target.name}.` },
    )
  }
  if (node === undefined) {
    return undefined
  }
  let owner = plan.classes.get(node)
  if (owner === undefined) {
    owner = { node, original: [...node.body.body], generated: [] }
    plan.classes.set(node, owner)
  }
  return owner
}
function singleMember(
  plan: ModulePlan,
  owner: TargetClass,
  config: { key: MethodKey; error: ErrorSite },
): TargetFunction | undefined {
  const { key, error } = config

  const matches = owner.original.filter((member) => offersMethod(member, key))
  const [member] = matches
  if (matches.length > SINGLE_ENTRY) {
    fail(error, 'TARGET', {
      message: `Ambiguous target method ${key.name}.`,
      at: undefined,
      details: {
        related: matches.map((item) =>
          targetLocation(error.details?.target?.id ?? '', item),
        ),
      },
    })
  }
  if (member === undefined) {
    return undefined
  }
  return planFunction(plan, member.value, { owner, method: member })
}
function injectionTarget(
  plan: ModulePlan,
  mixin: MixinDeclaration,
  config: { rule: InjectorRule; owner: TargetClass | undefined },
): TargetFunction | undefined {
  const { rule, owner } = config

  const error = ruleSite(mixin, rule, { target: owner?.node })
  if (mixin.target.kind === 'class') {
    if (owner === undefined || rule.method === undefined) {
      return undefined
    }
    return singleMember(plan, owner, { key: rule.method, error })
  }
  const matches = moduleFunctions(plan.index, mixin.target.name)
  if (matches.length > SINGLE_ENTRY) {
    fail(error, 'TARGET', {
      message: `Ambiguous target function ${mixin.target.name}.`,
      at: undefined,
      details: {
        related: matches.map((item) => targetLocation(mixin.module, item)),
      },
    })
  }
  const [node] = matches
  if (node === undefined) {
    return undefined
  }
  return planFunction(plan, node)
}

function checkFunction(
  fn: TargetFunction,
  snapshot: BindingsSnapshot,
  error: ErrorSite,
): void {
  if (fn.node.generator) {
    fail(error, 'UNSUPPORTED', {
      message: 'Generator targets are not supported.',
    })
  }
  walk(fn.node, ({ node }) => {
    if (isDirectEval(node, snapshot)) {
      fail(error, 'UNSUPPORTED', {
        message: 'Target function contains direct eval.',
        at: undefined,
        details: {
          target: targetLocation(error.details?.target?.id ?? '', node),
        },
      })
    }
  })
}
function headPosition(fn: TargetFunction, error: ErrorSite): Position {
  if (fn.method?.kind !== 'constructor' || !exists(fn.owner?.node.superClass)) {
    return { site: fn.bodySite, slot: fn.entry }
  }
  const first = fn.node.body.body[fn.entry]
  const originalCall = ((): Expression | undefined => {
    if (first?.type === 'ExpressionStatement') {
      return unparen(first.expression)
    }
    return undefined
  })()
  let superCalls = 0
  walk(fn.node, (loc) => {
    if (
      loc.node.type === 'CallExpression'
      && loc.node.callee.type === 'Super'
      && usesHandlerReceiver(loc, fn.node)
    ) {
      superCalls += NEXT
    }
  })
  if (
    originalCall?.type !== 'CallExpression'
    || originalCall.callee.type !== 'Super'
    || superCalls !== SINGLE_ENTRY
    || fn.node.params.some((param) => param.type === 'TSParameterProperty')
  ) {
    fail(error, 'UNSUPPORTED', {
      message:
        'A derived constructor requires one direct initial super() statement and no parameter properties.',
    })
  }
  return { site: fn.bodySite, slot: fn.entry + NEXT }
}
function standaloneCall(anchor: Anchor): Site | undefined {
  if (anchor.kind !== 'INVOKE') {
    return undefined
  }
  let loc = anchor.site
  while (
    loc.field === 'expression'
    && loc.up !== undefined
    && (loc.up.node.type === 'ParenthesizedExpression'
      || loc.up.node.type === 'TSAsExpression'
      || loc.up.node.type === 'TSNonNullExpression'
      || loc.up.node.type === 'TSSatisfiesExpression'
      || loc.up.node.type === 'TSTypeAssertion')
  ) {
    loc = loc.up
  }
  if (
    loc.up?.node.type === 'ExpressionStatement'
    && loc.field === 'expression'
  ) {
    return loc.up
  }
  return undefined
}
function callbackPosition(fn: TargetFunction, selected: Selected): Position {
  const { anchor, error } = selected
  if (anchor.kind === 'HEAD') {
    return headPosition(fn, error)
  }
  if (anchor.kind === 'TAIL') {
    return { site: fn.bodySite, slot: fn.node.body.body.length }
  }
  if (anchor.kind === 'RETURN') {
    return { site: anchor.site }
  }
  if (anchor.kind === 'INVOKE') {
    const statement = standaloneCall(anchor)
    if (statement === undefined) {
      return fail(error, 'UNSUPPORTED', {
        message: 'Inject can only observe an independent call statement.',
      })
    }
    return { site: statement }
  }
  return fail(error, 'UNSUPPORTED', {
    message: 'This is not a callback injection point.',
  })
}
function targetReturnType(fn: BodyFunction): TSType | undefined {
  const annotation = fn.returnType?.typeAnnotation
  if (
    fn.async
    && annotation?.type === 'TSTypeReference'
    && annotation.typeName.type === 'Identifier'
    && annotation.typeName.name === 'Promise'
    && annotation.typeArguments?.params.length === SINGLE_ENTRY
  ) {
    return annotation.typeArguments.params[FIRST_INDEX]
  }
  return annotation
}
type TargetType = NonNullable<ReturnType<typeof targetReturnType>>
function allowsLiteral(type: TargetType, value: ConstantValue): boolean {
  if (type.type === 'TSNumberKeyword') {
    return typeof value === 'number'
  }
  if (type.type === 'TSStringKeyword') {
    return typeof value === 'string'
  }
  if (type.type === 'TSBooleanKeyword') {
    return typeof value === 'boolean'
  }
  if (type.type === 'TSNullKeyword') {
    return value === ESTREE_NULL
  }
  if (
    type.type === 'TSUndefinedKeyword'
    || type.type === 'TSVoidKeyword'
    || type.type === 'TSBigIntKeyword'
    || type.type === 'TSSymbolKeyword'
    || type.type === 'TSObjectKeyword'
    || type.type === 'TSNeverKeyword'
  ) {
    return false
  }
  if (type.type === 'TSUnionType') {
    return type.types.some((item) => allowsLiteral(item, value))
  }
  if (type.type === 'TSLiteralType') {
    const expected = literalValue(type.literal)
    return expected === undefined || Object.is(expected, value)
  }
  return true
}
function voidReturnTarget(
  fn: TargetFunction,
  type: TSType | undefined,
): boolean {
  return (
    fn.method?.kind === 'set'
    || type?.type === 'TSVoidKeyword'
    || type?.type === 'TSUndefinedKeyword'
    || (type === undefined
      && !fn.nodes.some(
        ({ node }) =>
          node.type === 'ReturnStatement' && node.argument !== ESTREE_NULL,
      ))
  )
}
function validateSignalPayload(
  signal: Signal,
  error: ErrorSite,
  { type, voidTarget }: { type: TSType | undefined; voidTarget: boolean },
): void {
  if (voidTarget !== (signal.value === undefined)) {
    fail(error, 'UNSUPPORTED', {
      message: (():
        | 'This target requires Return() with no payload.'
        | 'This target requires Return(value).' => {
        if (voidTarget) {
          return 'This target requires Return() with no payload.'
        }
        return 'This target requires Return(value).'
      })(),
      at: signal.node,
    })
  }
  if (type !== undefined && signal.value !== undefined) {
    const value = literalValue(runtimeExpression(signal.value))
    if (value !== undefined && !allowsLiteral(type, value)) {
      fail(error, 'UNSUPPORTED', {
        message: 'Return payload contradicts the target return annotation.',
        at: signal.value,
      })
    }
  }
}
function validateSignals(
  fn: TargetFunction,
  selected: Selected,
  handler: PreparedHandler,
): void {
  if (handler.signals.size === EMPTY_COUNT) {
    return
  }
  const { error, anchor } = selected
  const type = targetReturnType(fn.node)
  const voidTarget = voidReturnTarget(fn, type)
  for (const signal of handler.signals.values()) {
    if (
      anchor.kind === 'INVOKE'
      || fn.method?.kind === 'constructor'
      || type?.type === 'TSNeverKeyword'
      || (fn.node.async && !handler.fn.async)
    ) {
      fail(error, 'UNSUPPORTED', {
        message:
          'This target or injection point does not permit a Return signal.',
        at: signal.node,
      })
    }
    validateSignalPayload(signal, error, { type, voidTarget })
  }
}
function callbackPoint(
  plan: ModulePlan,
  fn: TargetFunction,
  selected: Selected,
): CallbackPoint {
  const { anchor } = selected
  let key: Node | 'HEAD' | 'TAIL' = anchor.site.node
  if (anchor.kind === 'HEAD' || anchor.kind === 'TAIL') {
    key = anchor.kind
  }
  const already = fn.points.get(key)
  if (already !== undefined) {
    return already
  }
  const point = {
    anchor,
    position: callbackPosition(fn, selected),
    callbacks: [],
    returnValue: ((): string | undefined => {
      if (anchor.kind === 'RETURN' && anchor.node.argument !== ESTREE_NULL) {
        return plan.names.next('original')
      }
      return undefined
    })(),
  }
  fn.points.set(key, point)
  return point
}
function handlerLiteral(handler: BodyFunction): ArrowFunctionExpression {
  return arrow(handler.params, handler.body, handler.async)
}

/**
 * Create a separate identity for each executed Return, including inside
 * finally.
 */
function signalRecorder(
  value: string,
  active: string,
  item: string,
): ArrowFunctionExpression {
  const noPrototype: NullLiteral = {
    type: 'Literal',
    start: 0,
    end: 0,
    value: ESTREE_NULL,
    raw: ESTREE_NULL,
  }
  const record = objectNode([
    ['__proto__', noPrototype],
    ['value', identifier(value)],
    ['previous', identifier(active)],
  ])
  const update = assign(identifier(active), identifier(item))
  const declare = variable('const', item, record)
  const statements = block([
    declare,
    expressionStatement(update),
    returnNode(identifier(item)),
  ])
  return arrow([identifier(value)], statements)
}
function readSignal(
  active: string,
  cursor: string,
  outcome: string,
): Statement {
  const start = variable('let', cursor, identifier(active))
  const step = propertyOf(identifier(cursor), 'previous')
  const advance = assign(identifier(cursor), step)
  const unfinished = compare('!==', identifier(cursor), voidZero())
  const matched = compare('===', identifier(cursor), identifier(outcome))
  const payload = propertyOf(identifier(cursor), 'value')
  const returned = ifStatement(matched, returnNode(payload))
  return createNode('ForStatement', {
    init: start,
    test: unfinished,
    update: advance,
    body: block([returned]),
  })
}
function finishCallback(
  names: FreshNames,
  signal: string,
  outcome: Expression,
): Statement[] {
  const active = names.next('signals')
  const value = names.next('value')
  const item = names.next('carrier')
  const outcomeName = names.next('result')
  const cursor = names.next('cursor')
  const register = signalRecorder(value, active, item)
  return [
    variable('let', active),
    variable('const', signal, register),
    variable('const', outcomeName, outcome),
    readSignal(active, cursor, outcomeName),
  ]
}
function nameOrVoid(name: string | undefined): Expression {
  if (name === undefined) {
    return voidZero()
  }
  return identifier(name)
}
function stringOrVoid(value: string | undefined): Expression {
  if (value === undefined) {
    return voidZero()
  }
  return stringNode(value)
}
function arrayCopy(name: string): ArrayExpression {
  const arg = spread(identifier(name))
  return arrayNode([arg])
}
function callbackContext(
  args: string,
  point: CallbackPoint,
  context: { pointId: string | undefined; locals: ReadonlyMap<string, string> },
): CallExpression {
  const argArray = arrayCopy(args)
  const captured = objectNode(
    [...context.locals].map(([alias, name]) => [alias, identifier(name)]),
  )
  const ctx = objectNode([
    ['args', freeze(argArray)],
    ['returnValue', nameOrVoid(point.returnValue)],
    ['pointId', stringOrVoid(context.pointId)],
    ['locals', freeze(captured)],
  ])
  return freeze(ctx)
}
function callbackBody(
  plan: ModulePlan,
  point: CallbackPoint,
  config: {
    handler: PreparedHandler
    options: Migration
    args: string
    locals: ReadonlyMap<string, string>
    pointId: string | undefined
  },
): Statement[] {
  const { handler, options, args, locals, pointId } = config

  const ctx = callbackContext(args, point, { pointId, locals })
  const signal = ((): string | undefined => {
    if (handler.signals.size > EMPTY_COUNT) {
      return plan.names.next('signal')
    }
    return undefined
  })()
  const migrated = migrateHandler(
    handler,
    ((): Migration => {
      if (signal === undefined) {
        return options
      }
      return { ...options, signal }
    })(),
  )
  const invoke = call(handlerLiteral(migrated), [ctx])
  const outcome = (():
    | CallExpression
    | (AwaitExpression & { type: 'AwaitExpression' }) => {
    if (handler.fn.async) {
      return createNode('AwaitExpression', { argument: invoke })
    }
    return invoke
  })()
  if (signal === undefined) {
    return [expressionStatement(outcome)]
  }
  return finishCallback(plan.names, signal, outcome)
}
function planCallback(
  plan: ModulePlan,
  fn: TargetFunction,
  config: {
    selected: Selected
    handler: PreparedHandler
    mixin: MixinDeclaration
    rule: InjectorRule
    members: MemberBindings
  },
): void {
  const { selected, handler, mixin, rule, members } = config

  const { anchor, selector, error } = selected
  if (fn.method?.kind === 'constructor' && anchor.kind !== 'HEAD') {
    fail(error, 'UNSUPPORTED', {
      message: 'Only HEAD observation is supported on constructors.',
    })
  }
  if (handler.fn.async && !fn.node.async) {
    fail(error, 'UNSUPPORTED', {
      message: 'An async handler requires an async target.',
    })
  }
  validateSignals(fn, selected, handler)
  const point = callbackPoint(plan, fn, selected)
  const locals = capturedLocals(plan.index, fn.node, {
    rule,
    position: point.position,
    site: error,
  })
  const lookup: HostLookup = (name) =>
    plan.index.lookup(name, point.position.site)
  requireGlobal('Object', lookup, { error })
  const args = fn.entryArgs ?? plan.names.next('args')
  fn.entryArgs = args
  const body = callbackBody(plan, point, {
    handler,
    options: { mixin, rule, error, lookup, members, imports: plan.imports },
    args,
    locals,
    pointId: selector.id,
  })
  point.callbacks.push({ handler, locals, pointId: selector.id, body })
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
  plan: ModulePlan,
  mixin: MixinDeclaration,
  owner: TargetClass | undefined,
): MemberBindings {
  const members = new Map<string, MemberBinding>()
  for (const rule of mixin.rules) {
    if (!(rule.tag !== 'Shadow' && rule.tag !== 'Unique')) {
      const error = ruleSite(mixin, rule, { target: owner?.node })
      if (owner === undefined) {
        fail(error, 'TARGET', {
          message: `Missing class ${mixin.target.name} for ${rule.tag}.`,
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
function checkNewBridge(
  owner: TargetClass,
  rule: MemberRule,
  site: ErrorSite,
): void {
  for (const item of [...owner.original, ...owner.generated]) {
    if (!(!('static' in item) || item.static !== rule.static)) {
      const name = memberName(item, true)
      if (name === rule.name) {
        fail(site, 'CONFLICT', {
          message: `Bridge ${rule.name} already exists.`,
          at: undefined,
          details: {
            related: [targetLocation(site.details?.target?.id ?? '', item)],
          },
        })
      }
      if ('computed' in item && item.computed && name === undefined) {
        fail(site, 'UNSUPPORTED', {
          message: `Cannot prove the new bridge ${rule.name} does not collide with an unknown computed member.`,
        })
      }
    }
  }
}
function planBridge(
  plan: ModulePlan,
  mixin: MixinDeclaration,
  config: {
    rule:
      | Extract<MemberRule, { tag: 'Accessor' }>
      | (MemberRule & { tag: 'Invoker' })
    owner: TargetClass
    error: ErrorSite
  },
): void {
  const { rule, owner, error } = config

  checkNewBridge(owner, rule, error)
  const fn = structuredClone(readHandler(mixin, rule).fn)
  const [param] = fn.params
  if (rule.tag === 'Accessor') {
    const { field, mode } = rule
    const original = originalField(owner, field, {
      isStatic: rule.static,
      error,
    })
    const access = propertyOf(self(), field)
    if (mode === 'get') {
      fn.body.body = [returnNode(access)]
    } else {
      if (original.readonly === true) {
        fail(error, 'UNSUPPORTED', {
          message: `Field ${field} is readonly.`,
          at: undefined,
          details: {
            target: targetLocation(mixin.module, original),
          },
        })
      }
      if (param?.type !== 'Identifier') {
        throw new Error('Missing accessor parameter')
      }
      fn.body.body = [
        expressionStatement(assign(access, identifier(param.name))),
      ]
    }
  } else {
    const target = singleMember(plan, owner, { key: rule.method, error })
    if (target === undefined) {
      fail(error, 'TARGET', {
        message: `Missing target method ${rule.method.name} for Invoker.`,
      })
    }
    if (target.node.generator) {
      fail(error, 'UNSUPPORTED', {
        message: 'Invokers cannot forward to a generator method.',
      })
    }
    if (param?.type !== 'RestElement' || param.argument.type !== 'Identifier') {
      throw new Error('Missing invoker rest parameter')
    }
    const targetCall = propertyOf(self(), rule.method.name)
    const forwarded = spread(identifier(param.argument.name))
    fn.body.body = [returnNode(call(targetCall, [forwarded]))]
  }
  markSynthetic(fn)
  owner.generated.push(newMethod(rule.name, rule.static, fn))
}
function planOverwrite(
  plan: ModulePlan,
  mixin: MixinDeclaration,
  config: {
    rule: MemberRule & { tag: 'Overwrite' }
    owner: TargetClass
    members: MemberBindings
    error: ErrorSite
  },
): void {
  const { rule, owner, members, error } = config

  const fn = singleMember(plan, owner, { key: rule.method, error })
  if (fn === undefined) {
    fail(error, 'TARGET', {
      message: `Missing method ${rule.method.name} for Overwrite.`,
    })
  }
  const prior = fn.overwrite ?? fn.injection
  if (prior !== undefined) {
    conflicting(
      error,
      prior,
      'Overwrite cannot share a target body with another overwrite or injection.',
    )
  }
  const handler = readHandler(mixin, rule)
  checkFunction(fn, plan.index.snapshot, error)
  const { params } = fn.node
  if (
    handler.fn.async !== fn.node.async
    || handler.fn.generator
    || handler.fn.params.length !== params.length
    || !params.every((param, index) => {
      const other = handler.fn.params[index]
      return (
        param.type === 'Identifier'
        && other?.type === 'Identifier'
        && other.name === param.name
      )
    })
  ) {
    fail(error, 'UNSUPPORTED', {
      message:
        'Overwrite requires identical simple parameters and matching async flags.',
    })
  }
  const where = plan.index.site(fn.node)
  const lookup: HostLookup = (name) => {
    const found = plan.index.lookup(name, where)
    if (
      found?.kind === 'var'
      && found.owner === fn.node
      && where.up !== undefined
    ) {
      return plan.index.lookup(name, where.up)
    }
    return found
  }
  const replacement = migrateHandler(handler, {
    mixin,
    rule,
    members,
    error,
    lookup,
    imports: plan.imports,
  })
  fn.overwrite = error
  plan.overwrites.set(fn, replacement.body)
}
function planMember(
  plan: ModulePlan,
  mixin: MixinDeclaration,
  config: {
    rule: MemberRule
    owner: TargetClass | undefined
    members: MemberBindings
  },
): void {
  const { rule, owner, members } = config

  if (rule.tag === 'Shadow') {
    return
  }
  const error = ruleSite(mixin, rule, { target: owner?.node })
  if (owner === undefined) {
    return fail(error, 'TARGET', {
      message: `Missing class ${mixin.target.name} for ${rule.tag}.`,
    })
  }
  switch (rule.tag) {
    case 'Overwrite': {
      planOverwrite(plan, mixin, {
        rule: { ...rule, tag: 'Overwrite' },
        owner,
        members,
        error,
      })
      return
    }
    case 'Accessor': {
      planBridge(plan, mixin, { rule, owner, error })
      return
    }
    case 'Invoker': {
      planBridge(plan, mixin, {
        rule: { ...rule, tag: 'Invoker' },
        owner,
        error,
      })
      return
    }
    case 'Unique': {
      const binding = members.get(memberKey(rule.static, rule.name))
      if (binding === undefined) {
        return fail(error, 'BINDING', {
          message: 'Missing Unique private binding.',
        })
      }
      const handler = readHandler(mixin, rule)
      if (handler.fn.generator) {
        return fail(error, 'UNSUPPORTED', {
          message: 'Unique does not support generators.',
        })
      }
      const lookup: HostLookup = (name) =>
        plan.index.lookup(name, plan.index.site(owner.node))
      const migrated = migrateHandler(handler, {
        mixin,
        rule,
        members,
        error,
        lookup,
        imports: plan.imports,
      })
      owner.generated.push(newMethod(binding.name, rule.static, migrated))
      return undefined
    }
    default: {
      throw new TypeError('Unexpected normalized rule or point kind')
    }
  }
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

type CallAnchor = Extract<Anchor, { kind: 'INVOKE' }>
function unspreadArguments(
  node: CallExpression,
  error: ErrorSite,
): Expression[] {
  return node.arguments.map((arg) => {
    if (arg.type === 'SpreadElement') {
      return fail(error, 'UNSUPPORTED', {
        message: 'This call rewrite cannot use spread arguments.',
      })
    }
    return arg
  })
}
function expressionEdit(
  plan: ModulePlan,
  location: Site,
  config: { value: Expression; error: ErrorSite },
): void {
  const { value, error } = config

  plan.edits.add({ location, value, error })
}
interface CallBindings {
  readonly receiver: string
  readonly callee: string
  readonly args: string
}
function checkArgumentResult(
  value: IdentifierReference,
  count: number,
): Statement {
  const isArray = builtin('Array', 'isArray', [value])
  const wrongType = createNode('UnaryExpression', {
    operator: '!',
    argument: isArray,
    prefix: true,
  })
  const wrongCount = compare(
    '!==',
    propertyOf(value, 'length'),
    numberNode(count),
  )
  const invalid = createNode('LogicalExpression', {
    operator: '||',
    left: wrongType,
    right: wrongCount,
  })
  const message = stringNode(
    'ModifyArgs must return an array of the original length.',
  )
  const argument = createNode('NewExpression', {
    callee: identifier('TypeError'),
    arguments: [message],
  })
  const bad = createNode('ThrowStatement', { argument })
  return ifStatement(invalid, bad)
}
function modifiedArgumentsBody(
  names: FreshNames,
  handler: ArrowFunctionExpression,
  config: { bindings: CallBindings; args: Expression[] },
): Statement[] {
  const output = names.next('modified')
  const { bindings, args } = config
  const input = freeze(identifier(bindings.args))
  const replaced = call(handler, [input])
  const elements = args.map((_argument, index) =>
    indexOfValue(identifier(output), index),
  )
  const forwarded = arrayNode(elements)
  const invocation = builtin('Reflect', 'apply', [
    identifier(bindings.callee),
    identifier(bindings.receiver),
    forwarded,
  ])
  return [
    variable('const', output, replaced),
    checkArgumentResult(identifier(output), args.length),
    returnNode(invocation),
  ]
}
function redirectBody(
  handler: ArrowFunctionExpression,
  bindings: CallBindings,
): Statement[] {
  const context = objectNode([
    ['receiver', identifier(bindings.receiver)],
    ['callee', identifier(bindings.callee)],
    ['args', identifier(bindings.args)],
  ])
  const invocation = call(handler, [context])
  return [returnNode(invocation)]
}
function callWrapperBody(
  names: FreshNames,
  handler: BodyFunction,
  config: { bindings: CallBindings; args: Expression[]; redirect: boolean },
): Statement[] {
  const action = handlerLiteral(handler)
  if (config.redirect) {
    return redirectBody(action, config.bindings)
  }
  return modifiedArgumentsBody(names, action, config)
}
function callWrapper(
  plan: ModulePlan,
  handler: BodyFunction,
  config: {
    args: Expression[]
    receiver: Expression
    callee: Expression
    redirect: boolean
  },
): Expression {
  const { args, receiver, callee, redirect } = config
  const bindings = {
    receiver: plan.names.next('receiver'),
    callee: plan.names.next('callee'),
    args: plan.names.next('arguments'),
  }
  const body = callWrapperBody(plan.names, handler, {
    args,
    bindings,
    redirect,
  })
  const params = Object.values(bindings).map((name) => identifier(name))
  const wrapper = arrow(params, block(body))
  return call(wrapper, [receiver, callee, arrayNode(args)])
}
function planWholeCall(
  plan: ModulePlan,
  fn: TargetFunction,
  config: {
    anchor: CallAnchor
    args: Expression[]
    handler: BodyFunction
    options: Migration
  },
): void {
  const { anchor, args, handler, options } = config

  const redirect = options.rule.tag === 'Redirect'
  if (!redirect) {
    for (const name of ['Array', 'Object', 'Reflect', 'TypeError']) {
      requireGlobal(name, options.lookup, { error: options.error })
    }
  }
  const callee = runtimeExpression(anchor.node.callee)
  if (callee.type !== 'MemberExpression') {
    expressionEdit(plan, anchor.site, {
      value: callWrapper(plan, handler, {
        args,
        receiver: voidZero(),
        callee: anchor.node.callee,
        redirect,
      }),
      error: options.error,
    })
    return
  }
  const member = namedKey(callee.property)
  if (callee.computed || member === undefined) {
    fail(options.error, 'UNSUPPORTED', {
      message: 'Expected a direct member call.',
    })
  }
  const receiver = plan.names.next('recv')
  fn.temps.push(receiver)
  // Keep the original receiver and arguments in the target's execution body, including await.
  const save = assign(identifier(receiver), callee.object)
  const invoke = callWrapper(plan, handler, {
    args,
    receiver: identifier(receiver),
    callee: propertyOf(identifier(receiver), member),
    redirect,
  })
  expressionEdit(plan, anchor.site, {
    value: createNode('SequenceExpression', { expressions: [save, invoke] }),
    error: options.error,
  })
}
function planExpression(
  plan: ModulePlan,
  fn: TargetFunction,
  config: {
    selected: Selected
    prepared: PreparedHandler
    mixin: MixinDeclaration
    rule: InjectorRule
    members: MemberBindings
  },
): void {
  const { selected, prepared, mixin, rule, members } = config

  const { anchor, error } = selected
  if (prepared.fn.async || fn.method?.kind === 'constructor') {
    fail(error, 'UNSUPPORTED', {
      message:
        'Expression rules need a synchronous handler and a non-constructor target.',
    })
  }
  const lookup: HostLookup = (name) => plan.index.lookup(name, anchor.site)
  const options = { mixin, rule, members, imports: plan.imports, lookup, error }
  const handler = migrateHandler(prepared, options)
  if (anchor.kind === 'LOCAL' || anchor.kind === 'CONSTANT') {
    expressionEdit(plan, anchor.site, {
      value: call(handlerLiteral(handler), [anchor.node]),
      error,
    })
    return
  }
  if (anchor.kind !== 'INVOKE') {
    return fail(error, 'UNSUPPORTED', {
      message: 'Expected an expression injection point.',
    })
  }
  const args = unspreadArguments(anchor.node, error)
  if (rule.tag === 'ModifyArg') {
    const argument = ((): Expression | undefined => {
      if (rule.index === undefined) {
        return undefined
      }
      return args[rule.index]
    })()
    if (argument === undefined) {
      return fail(error, 'UNSUPPORTED', {
        message: `No original argument at index ${rule.index}.`,
      })
    }
    expressionEdit(plan, plan.index.site(argument), {
      value: call(handlerLiteral(handler), [argument]),
      error,
    })
  } else {
    planWholeCall(plan, fn, { anchor, args, handler, options })
  }
}
function planInjection(
  plan: ModulePlan,
  mixin: MixinDeclaration,
  config: {
    rule: InjectorRule
    owner: TargetClass | undefined
    members: MemberBindings
  },
): void {
  const { rule, owner, members } = config

  const fn = injectionTarget(plan, mixin, { rule, owner })
  if (fn === undefined) {
    matchCount(mixin, rule, { count: 0, target: owner?.node })
    return
  }
  const selected = selectPoints({ index: plan.index, fn, rule, mixin })
  const [first] = selected
  if (first === undefined) {
    return
  }
  if (fn.overwrite !== undefined) {
    conflicting(
      first.error,
      fn.overwrite,
      'Injection overlaps a planned Overwrite.',
    )
  }
  checkFunction(fn, plan.index.snapshot, first.error)
  const handler = readHandler(mixin, rule)
  if (handler.fn.generator) {
    fail(first.error, 'UNSUPPORTED', {
      message: 'Generator handlers are not supported.',
    })
  }
  for (const point of selected) {
    if (rule.tag === 'Inject') {
      planCallback(plan, fn, { selected: point, handler, mixin, rule, members })
    } else {
      planExpression(plan, fn, {
        selected: point,
        prepared: handler,
        mixin,
        rule,
        members,
      })
    }
  }
  fn.injection ??= first.error
}
function planMixin(
  plan: ModulePlan,
  mixin: MixinDeclaration,
  issues: MixinIssue[],
): void {
  const owner = ((): TargetClass | undefined => {
    if (mixin.target.kind === 'class') {
      return getTargetClass(plan, mixin)
    }
    return undefined
  })()
  const members = bindClassMembers(plan, mixin, owner)
  for (const rule of mixin.rules) {
    checked(issues, () => {
      if (isInjector(rule)) {
        planInjection(plan, mixin, { rule, owner, members })
      } else {
        planMember(plan, mixin, { rule, owner, members })
      }
    })
  }
}
function weave(
  input: PluginInput,
  mixins: readonly MixinDeclaration[],
): Program {
  const [firstMixin] = mixins
  if (firstMixin === undefined) {
    return input.program
  }
  if (
    input.semantic.sourceType !== 'js/module'
    && input.semantic.sourceType !== 'ts/module'
  ) {
    fail(
      {
        phase: 'weave',
        source: firstMixin.source,
        details: { target: targetLocation(input.filename) },
      },
      'UNSUPPORTED',
      { message: 'Mixin targets must be JavaScript or TypeScript ESM.' },
    )
  }
  const program = structuredClone(input.program)
  const index = makeTargetIndex(program, input.semantic)
  const names = makeFreshNames()
  names.reserve(program)
  for (const mixin of mixins) {
    for (const rule of mixin.rules) {
      if (rule.handler !== undefined) {
        names.reserve(rule.handler.fn)
      }
    }
  }
  const plan: ModulePlan = {
    index,
    names,
    imports: makeImportPlan(names),
    edits: makeExpressionPlan(),
    functions: new Map(),
    classes: new Map(),
    overwrites: new Map(),
  }
  const issues: MixinIssue[] = []
  for (const mixin of mixins) {
    checked(issues, () => {
      planMixin(plan, mixin, issues)
    })
  }
  if (issues.length > EMPTY_COUNT) {
    throw new MixinError(issues)
  }
  applyPlan(plan)
  return program
}

function pluginFor(
  modules: ReadonlyMap<string, readonly MixinDeclaration[]>,
): TransformPlugin {
  return javascriptPlugin('mixin-js', (input) => {
    const mixins = modules.get(input.filename)
    if (mixins === undefined) {
      return {}
    }
    return { program: weave(input, mixins) }
  })
}

async function loadPlugin(
  { sources, ...options }: PluginOptions,
  wrap: (loaded: LoadedMixins) => TransformPlugin,
): Promise<TransformPlugin> {
  return wrap(await loadMixins(sources, options))
}

/** Create the Oxc plugin from an already loaded, reusable declaration set. */
function createMixinPlugin(loaded: LoadedMixins): TransformPlugin

/** Read a source manifest now, then create the equivalent Oxc plugin. */
function createMixinPlugin(input: PluginOptions): Promise<TransformPlugin>

function createMixinPlugin(
  input: LoadedMixins | PluginOptions,
): TransformPlugin | Promise<TransformPlugin> {
  const loaded = loadedRules.get(input)
  if (loaded !== undefined) {
    return pluginFor(loaded)
  }
  if ('sources' in input) {
    return loadPlugin(input, createMixinPlugin)
  }
  throw new TypeError(
    'Expected a source manifest or a value returned by loadMixins.',
  )
}

export {
  Accessor,
  type AccessorOptions,
  At,
  type CalleeSelector,
  type ConstantPointOptions,
  type ConstantValue,
  Inject,
  type InjectOptions,
  type InjectionContext,
  type InjectionPoint,
  type InvokePointOptions,
  Invoker,
  type InvokerOptions,
  type LoadOptions,
  type LoadedMixins,
  type LocalPointOptions,
  type MethodSelector,
  type MethodTarget,
  Mixin,
  MixinError,
  type MixinIssue,
  type MixinIssueCode,
  type MixinLocation,
  type MixinOptions,
  type MixinSource,
  ModifyArg,
  type ModifyArgOptions,
  ModifyArgs,
  type ModifyArgsOptions,
  ModifyConstant,
  type ModifyConstantOptions,
  ModifyVariable,
  type ModifyVariableOptions,
  type OrdinalPointOptions,
  Overwrite,
  type OverwriteOptions,
  type PluginOptions,
  type PointKind,
  type PointOptions,
  Redirect,
  type RedirectContext,
  type RedirectOptions,
  Return,
  type ReturnSignal,
  Shadow,
  type ShadowOptions,
  Slice,
  type SliceOptions,
  type SourceReader,
  Unique,
  createMixinPlugin,
  loadMixins,
}
