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

const MARKER_MODULE = 'mixin-js'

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
  type LocalPointOptions,
  MARKER_MODULE,
  type MethodSelector,
  type MethodTarget,
  Mixin,
  type MixinOptions,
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
  Unique,
}
