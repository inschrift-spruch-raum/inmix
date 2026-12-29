import type { Class, ImportDeclaration, PluginInput } from 'oxc-transformer'

import type { BindingsSnapshot } from '#src/ast/semantics'
import { makeBindingsSnapshot } from '#src/ast/semantics'
import {
  EMPTY_COUNT,
  ESTREE_NULL,
  FIRST_INDEX,
  SINGLE_ENTRY,
  declaration,
  exists,
  fieldMember,
  isTypeDeclaration,
  methodMember,
  namedKey,
} from '#src/ast/syntax'
import { InmixError, checked, fail, range } from '#src/diagnostics'
import type { ErrorSite, InmixIssue } from '#src/diagnostics'
import { MARKER_MODULE } from '#src/markers'

import { scanHandler } from './handlers.ts'
import type { InmixDeclaration, Rule } from './model.ts'
import { validModule } from './model.ts'
import { makeDeclarationReader } from './points.ts'
import { decodeRule } from './rules.ts'
import type { DeclarationReader, DslValue } from './values.ts'

const DEFAULT_PRIORITY = 1000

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

function decodeInmix(
  node: Class,
  site: ErrorSite,
  bindings: BindingsSnapshot,
): InmixDeclaration {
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
      'Expected a named Inmix class with one decorator and no superclass.',
      node,
    )
  }
  const mark = reader.marker(decorator.expression)
  if (mark.name !== 'Inmix' || mark.args.length !== SINGLE_ENTRY) {
    return reader.bad('Expected exactly one @Inmix(options).', decorator)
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
      'Inmix must target exactly one named class or function.',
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
  const issues: InmixIssue[] = []
  const rules: Rule[] = []
  for (const member of node.body.body) {
    const rule = checked(issues, () => {
      const decoded = decodeRule(reader, member, target)
      const key = `${decoded.static}:${decoded.name}`
      if (keys.has(key)) {
        return reader.bad(`Duplicate Inmix member ${decoded.name}.`, member)
      }
      keys.add(key)
      return decoded
    })
    if (rule !== undefined) {
      rules.push(rule)
    }
  }
  if (issues.length > EMPTY_COUNT) {
    throw new InmixError(issues)
  }
  if (rules.length === EMPTY_COUNT) {
    return reader.bad('Inmix class contains no rules.', node)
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

function verifyInmixImport(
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
    reader.bad('inmix markers require ordinary named imports.', node)
  }
}

function captureClass(
  inmix: InmixDeclaration,
  node: Class,
  config: { bindings: BindingsSnapshot; validateOnly: boolean },
): void {
  const { bindings, validateOnly } = config

  const issues: InmixIssue[] = []
  for (const rule of inmix.rules) {
    if (!(rule.tag === 'Shadow')) {
      const member = node.body.body.find(
        (candidate) =>
          methodMember(candidate)
          && candidate.static === rule.static
          && namedKey(candidate.key) === rule.name,
      )
      if (member === undefined) {
        fail({ phase: 'load', source: inmix.source }, 'DECLARATION', {
          message: 'A rule method did not survive declaration preparation.',
          at: rule.position,
        })
      }
      const prepared = checked(issues, () =>
        scanHandler(inmix, rule, { member, bindings }),
      )
      if (!validateOnly && prepared !== undefined) {
        rule.handler = prepared
      }
    }
  }
  if (issues.length > EMPTY_COUNT) {
    throw new InmixError(issues)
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
): InmixDeclaration[] {
  const bindings = makeBindingsSnapshot(input.program, input.semantic)
  const reader = makeDeclarationReader(site, bindings)
  const collected: InmixDeclaration[] = []
  const issues: InmixIssue[] = []
  for (const item of input.program.body) {
    checked(issues, () => {
      if (item.type === 'ImportDeclaration') {
        verifyInmixImport(reader, item)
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
          'Inmix modules may only contain imports, named Inmix classes, and erasable type declarations.',
          item,
        )
        return
      }
      const inmix = decodeInmix(node, site, bindings)
      captureClass(inmix, node, { bindings, validateOnly: true })
      stripDsl(node)
      collected.push(inmix)
    })
  }
  if (issues.length > EMPTY_COUNT) {
    throw new InmixError(issues)
  }
  if (collected.length === EMPTY_COUNT) {
    reader.bad('Source does not declare any Inmixes.')
  }
  return collected
}

function captureModule(
  input: PluginInput,
  collected: readonly InmixDeclaration[],
): void {
  const bindings = makeBindingsSnapshot(input.program, input.semantic)
  const classes = input.program.body.map(declaration)
  for (const inmix of collected) {
    const node = classes.find(
      (item) =>
        item?.type === 'ClassDeclaration'
        && item.id?.name === inmix.name
        && item.start === inmix.source.range?.start,
    )
    if (node?.type !== 'ClassDeclaration') {
      fail({ phase: 'load', source: inmix.source }, 'DECLARATION', {
        message: 'Inmix class did not survive declaration preparation.',
      })
    }
    captureClass(inmix, node, { bindings, validateOnly: false })
  }
}

export { captureModule, collectModule }
