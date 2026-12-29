import type {
  ImportDeclaration,
  Node,
  Program,
  SemanticSnapshot,
} from 'oxc-transformer'

import { MARKER_MODULE } from '#src/markers'

import type { NameSpan } from './syntax.ts'
import { namedKey, runtimeExpression, spanKey } from './syntax.ts'

interface ValueImport {
  readonly declaration: ImportDeclaration
  readonly name: string
  readonly kind: 'named' | 'default' | 'namespace'
}

type ReferenceRecord = SemanticSnapshot['references'][number]

type SymbolEntry = Readonly<SemanticSnapshot['symbols'][number]>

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

export {
  type BindingsSnapshot,
  type ValueImport,
  isDirectEval,
  makeBindingsSnapshot,
}
