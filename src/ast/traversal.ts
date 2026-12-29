import type { Node } from 'oxc-transformer'
import { isNode, visitorKeys } from 'oxc-transformer'

import { isClass, isFunction } from './syntax.ts'

interface Site {
  readonly node: Node
  readonly up: Site | undefined
  readonly field: string | undefined
  readonly index: number | undefined
}

type Enter = ((site: Site) => boolean) | ((site: Site) => void)

type Exit = (site: Site) => void

// Oxc's visitor keys are the single definition of child fields. These sites never enter AST output.
function visitSite(site: Site, enter: Enter, exit?: Exit): void {
  if (enter(site) === false) {
    exit?.(site)
    return
  }
  for (const field of visitorKeys[site.node.type] ?? []) {
    const child: unknown = Reflect.get(site.node, field)
    if (Array.isArray(child)) {
      for (const [index, item] of child.entries()) {
        if (isNode(item)) {
          visitSite({ node: item, up: site, field, index }, enter, exit)
        }
      }
    } else if (isNode(child)) {
      visitSite({ node: child, up: site, field, index: undefined }, enter, exit)
    }
  }
  exit?.(site)
}

function walk(node: Node, enter: Enter, exit?: Exit): void {
  visitSite(
    { node, up: undefined, field: undefined, index: undefined },
    enter,
    exit,
  )
}

function replaceAt({ up, field, index }: Site, node: Node): void {
  if (up === undefined || field === undefined) {
    throw new Error('Cannot replace the AST root here')
  }
  if (index === undefined) {
    Reflect.set(up.node, field, node)
  } else {
    const slots: unknown = Reflect.get(up.node, field)
    if (!Array.isArray(slots)) {
      throw new TypeError('Expected an AST list')
    }
    slots[index] = node
  }
}

function isReferenceSite({ up, field }: Site): boolean {
  const parent = up?.node
  if (parent === undefined) {
    return false
  }
  if (field === 'key' && 'computed' in parent && !parent.computed) {
    return false
  }
  if (
    field === 'property'
    && parent.type === 'MemberExpression'
    && !parent.computed
  ) {
    return false
  }
  return (
    field !== 'label'
    && !parent.type.startsWith('Import')
    && parent.type !== 'MetaProperty'
  )
}

function enclosingFunction(site: Site): Node | undefined {
  for (let parent = site.up; parent !== undefined; parent = parent.up) {
    if (isFunction(parent.node)) {
      return parent.node
    }
  }
  return undefined
}

function skipParens(site: Site): Site {
  let outer = site
  while (outer.up?.node.type === 'ParenthesizedExpression') {
    outer = outer.up
  }
  return outer
}

function usesHandlerReceiver(site: Site, root: Node): boolean {
  for (
    let child = site, parent = site.up;
    parent !== undefined;
    child = parent, parent = parent.up
  ) {
    if (parent.node === root) {
      return true
    }
    const { node } = parent
    if (isFunction(node) && node.type !== 'ArrowFunctionExpression') {
      return false
    }
    if (node.type === 'StaticBlock') {
      return false
    }
    if (
      isClass(node)
      && child.field !== 'superClass'
      && child.field !== 'decorators'
    ) {
      // Computed names evaluate in the enclosing receiver rather than in an element body.
      let element: Site = site
      while (element.up !== undefined && element.up.up !== child) {
        element = element.up
      }
      if (element.field !== 'key' && element.field !== 'decorators') {
        return false
      }
    }
  }
  return false
}

export {
  type Site,
  enclosingFunction,
  isReferenceSite,
  replaceAt,
  skipParens,
  usesHandlerReceiver,
  visitSite,
  walk,
}
