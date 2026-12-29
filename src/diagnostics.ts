import type { Range } from 'oxc-transformer'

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

type BadDeclaration = (message: string, node?: Range) => never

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

interface DeclarationReporter {
  readonly bad: BadDeclaration
}

function makeDeclarationReporter(site: ErrorSite): DeclarationReporter {
  return {
    bad(message, node) {
      return fail(site, 'DECLARATION', { message, at: node })
    },
  }
}

export {
  type BadDeclaration,
  type DeclarationReporter,
  type ErrorSite,
  MixinError,
  type MixinIssue,
  type MixinIssueCode,
  type MixinLocation,
  checked,
  fail,
  makeDeclarationReporter,
  range,
}
