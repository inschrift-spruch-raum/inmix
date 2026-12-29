import type {
  PluginInput,
  PluginOutput,
  TransformPlugin,
} from 'oxc-transformer'
import { oxc_transform_typescript, transform } from 'oxc-transformer'

import { EMPTY_COUNT, FIRST_INDEX } from './ast/syntax.ts'
import { captureModule, collectModule } from './declarations/collect.ts'
import { isTypeScript, validModule } from './declarations/model.ts'
import type { MixinDeclaration } from './declarations/model.ts'
import { MixinError, range } from './diagnostics.ts'
import type { MixinIssue, MixinLocation } from './diagnostics.ts'
import { weave } from './weave/index.ts'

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
  type LoadOptions,
  type LoadedMixins,
  type MixinSource,
  type PluginOptions,
  type SourceReader,
  createMixinPlugin,
  loadMixins,
}
