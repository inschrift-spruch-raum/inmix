import { readFile } from 'node:fs/promises'

import { createMixinPlugin, loadMixins } from 'mixin-js'
import { oxc_transform_typescript, transform } from 'oxc-transformer'

const ruleId = 'rules/counter.mixin.ts'
const targetId = 'game/counter.ts'
const ruleURL = new URL('../shared/' + ruleId, import.meta.url)
const targetURL = new URL('../shared/' + targetId, import.meta.url)

// The host decides which source files the manifest reader can open.
async function read(url, signal) {
  if (url.href !== ruleURL.href && url.href !== targetURL.href) {
    throw new Error('Unexpected source URL: ' + url.href)
  }
  return readFile(url, { encoding: 'utf8', signal })
}

const loaded = await loadMixins([{ id: ruleId, url: ruleURL }], { read })
const plugin = createMixinPlugin(loaded)
const source = await read(targetURL)

async function compile(plugins) {
  const result = await transform(targetId, source, {
    sourceType: 'module',
    // Weave while the original TypeScript syntax is still available.
    plugins: [...plugins, oxc_transform_typescript()],
  })
  if (result.errors.some(({ severity }) => severity === 'Error')) {
    throw new Error(result.errors.map(({ message }) => message).join('\n'))
  }
  return result.code
}

async function run(code) {
  // The trusted demo output has no imports, so no file needs to be written.
  const { Counter } = await import('data:text/javascript,' + encodeURIComponent(code))
  const counter = new Counter()
  return [counter.tick(0), counter.tick(2)]
}

const original = await run(await compile([]))
const woven = await run(await compile([plugin]))
console.log('Target:', loaded.targetModules.join(', '))
console.table([
  { call: 'tick(0)', original: original[0], woven: woven[0] },
  { call: 'tick(2)', original: original[1], woven: woven[1] },
])
