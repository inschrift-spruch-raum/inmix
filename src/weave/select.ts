import type { Node, Range } from 'oxc-transformer'

import { FIRST_INDEX, SINGLE_ENTRY } from '#src/ast/syntax'
import type {
  InjectorRule,
  MixinDeclaration,
  Selector,
  SliceSpec,
} from '#src/declarations/model'
import { fail } from '#src/diagnostics'
import type { ErrorSite } from '#src/diagnostics'
import type { PointKind } from '#src/markers'

import { candidates } from './candidates.ts'
import type { LocalBinding, TargetIndex } from './target-index.ts'
import { ruleSite } from './target-index.ts'
import type { Anchor, Selected, TargetFunction } from './targets.ts'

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

export { matchCount, selectPoints }
