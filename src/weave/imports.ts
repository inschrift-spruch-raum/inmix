import type {
  IdentifierReference,
  ImportDeclaration,
  Node,
  StringLiteral,
} from 'oxc-transformer'
import { createNode } from 'oxc-transformer'

import { identifier, stringNode } from '#src/ast/factory'
import type { ValueImport } from '#src/ast/semantics'
import {
  EMPTY_COUNT,
  ESTREE_NULL,
  FIRST_INDEX,
  IDENTIFIER_NAME,
  NEXT,
  exists,
} from '#src/ast/syntax'
import { walk } from '#src/ast/traversal'
import { hasControlCharacter } from '#src/declarations/model'
import type { MixinDeclaration } from '#src/declarations/model'
import { fail, range } from '#src/diagnostics'
import type { ErrorSite } from '#src/diagnostics'

const DIRECTORY_END = -1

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

export { type FreshNames, type ImportPlan, makeFreshNames, makeImportPlan }
