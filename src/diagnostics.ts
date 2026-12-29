import type { Range } from 'oxc-transformer'

type InmixIssueCode =
  | 'SOURCE'
  | 'DECLARATION'
  | 'TARGET'
  | 'MATCH_COUNT'
  | 'UNSUPPORTED'
  | 'BINDING'
  | 'CONFLICT'

interface InmixLocation {
  readonly id: string
  readonly url?: string
  /** Zero-based, end-exclusive UTF-16 offsets in the named input. */
  readonly range?: Readonly<Range>
}

interface InmixIssue {
  readonly code: InmixIssueCode
  readonly phase: 'load' | 'weave'
  readonly message: string
  readonly source: InmixLocation
  readonly target?: InmixLocation
  readonly rule?: string
  readonly pointId?: string
  readonly sliceId?: string
  readonly boundary?: 'from' | 'to'
  readonly capture?: string
  readonly require?: number
  readonly expect?: number
  readonly actual?: number
  readonly related?: readonly InmixLocation[]
}

/** A load or weave failure; Oxc may expose it through the rejection's `cause`. */
class InmixError extends Error {
  public override readonly name = 'InmixError'
  public readonly issues: readonly InmixIssue[]

  public constructor(issues: readonly InmixIssue[], options?: ErrorOptions) {
    super(
      issues
        .map((issue) => `${issue.code}: ${issue.source.id}: ${issue.message}`)
        .join('\n'),
      options,
    )
    this.issues = Object.freeze([...issues])
  }
}

type IssueDetails = Omit<InmixIssue, 'code' | 'phase' | 'message' | 'source'>

interface ErrorSite {
  readonly source: InmixLocation
  readonly phase: InmixIssue['phase']
  readonly details?: IssueDetails
}

function range({ start, end }: Range): Range {
  return { start, end }
}

function fail(
  site: ErrorSite,
  code: InmixIssueCode,
  config: {
    message: string
    at?: Range | undefined
    details?: IssueDetails | undefined
  },
): never {
  const { message, at, details } = config

  const source = ((): InmixLocation => {
    if (at === undefined) {
      return site.source
    }
    return { ...site.source, range: range(at) }
  })()
  throw new InmixError([
    { code, phase: site.phase, message, source, ...site.details, ...details },
  ])
}

type BadDeclaration = (message: string, node?: Range) => never

function checked<Value>(
  issues: InmixIssue[],
  action: () => Value,
): Value | undefined {
  try {
    return action()
  } catch (error) {
    if (!(error instanceof InmixError)) {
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
  InmixError,
  type InmixIssue,
  type InmixIssueCode,
  type InmixLocation,
  checked,
  fail,
  makeDeclarationReporter,
  range,
}
