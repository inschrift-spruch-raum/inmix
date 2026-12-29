import type { PluginInput, Program } from 'oxc-transformer'

import { EMPTY_COUNT } from '#src/ast/syntax'
import type { InmixDeclaration } from '#src/declarations/model'
import { InmixError, checked, fail } from '#src/diagnostics'
import type { InmixIssue } from '#src/diagnostics'

import { applyPlan, makeExpressionPlan } from './edit-plan.ts'
import type { ModulePlan } from './edit-plan.ts'
import { makeFreshNames, makeImportPlan } from './imports.ts'
import { planInmix } from './rules.ts'
import { makeTargetIndex, targetLocation } from './target-index.ts'

function weave(
  input: PluginInput,
  inmixes: readonly InmixDeclaration[],
): Program {
  const [firstInmix] = inmixes
  if (firstInmix === undefined) {
    return input.program
  }
  if (
    input.semantic.sourceType !== 'js/module'
    && input.semantic.sourceType !== 'ts/module'
  ) {
    fail(
      {
        phase: 'weave',
        source: firstInmix.source,
        details: { target: targetLocation(input.filename) },
      },
      'UNSUPPORTED',
      { message: 'Inmix targets must be JavaScript or TypeScript ESM.' },
    )
  }
  const program = structuredClone(input.program)
  const index = makeTargetIndex(program, input.semantic)
  const names = makeFreshNames()
  names.reserve(program)
  for (const inmix of inmixes) {
    for (const rule of inmix.rules) {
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
  const issues: InmixIssue[] = []
  for (const inmix of inmixes) {
    checked(issues, () => {
      planInmix(plan, inmix, issues)
    })
  }
  if (issues.length > EMPTY_COUNT) {
    throw new InmixError(issues)
  }
  applyPlan(plan)
  return program
}

export { weave }
