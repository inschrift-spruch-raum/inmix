import type { PluginInput, Program } from 'oxc-transformer'

import { EMPTY_COUNT } from '#src/ast/syntax'
import type { MixinDeclaration } from '#src/declarations/model'
import { MixinError, checked, fail } from '#src/diagnostics'
import type { MixinIssue } from '#src/diagnostics'

import { applyPlan, makeExpressionPlan } from './edit-plan.ts'
import type { ModulePlan } from './edit-plan.ts'
import { makeFreshNames, makeImportPlan } from './imports.ts'
import { planMixin } from './rules.ts'
import { makeTargetIndex, targetLocation } from './target-index.ts'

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

export { weave }
