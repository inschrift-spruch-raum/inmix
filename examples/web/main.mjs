const runButton = document.querySelector('#run')
const status = document.querySelector('#status')
const results = document.querySelector('#results')
const targetCode = document.querySelector('#target-code')
const wovenCode = document.querySelector('#woven-code')

const ruleId = 'rules/counter.mixin.ts'
const targetId = 'game/counter.ts'

async function read(url, signal) {
  const response = await fetch(url, { mode: 'same-origin', redirect: 'error', signal })
  if (!response.ok) {
    throw new Error(`Could not read ${url.pathname}: HTTP ${response.status}`)
  }
  return response.text()
}

async function execute(code) {
  // The output is from the trusted example and has no runtime imports.
  const url = URL.createObjectURL(new Blob([code], { type: 'text/javascript' }))
  try {
    const { Counter } = await import(/* @vite-ignore */ url)
    const counter = new Counter()
    return [counter.tick(0), counter.tick(2)]
  } finally {
    URL.revokeObjectURL(url)
  }
}

async function compileAndRun() {
  runButton.disabled = true
  results.hidden = true
  status.textContent = 'Loading Oxc and compiling…'
  try {
    if (!globalThis.crossOriginIsolated || typeof SharedArrayBuffer !== 'function') {
      throw new Error('Oxc needs cross-origin isolation. Use the Vite server from the example instructions.')
    }

    // Load Oxc only after checking that the page can use threaded WebAssembly.
    const { createMixinPlugin } = await import('mixin-js')
    const { oxc_transform_typescript, transform } = await import('oxc-transformer')
    const url = new URL(ruleId, document.baseURI)
    const plugin = await createMixinPlugin({ sources: [{ id: ruleId, url }], read })
    const source = await read(new URL(targetId, document.baseURI))

    async function compile(plugins) {
      const result = await transform(targetId, source, {
        sourceType: 'module',
        plugins: [...plugins, oxc_transform_typescript()],
      })
      if (result.errors.some(({ severity }) => severity === 'Error')) {
        throw new Error(result.errors.map(({ message }) => message).join('\n'))
      }
      return result.code
    }

    const original = await execute(await compile([]))
    const woven = await compile([plugin])
    const actual = await execute(woven)

    document.querySelector('#original-zero').textContent = String(original[0])
    document.querySelector('#original-two').textContent = String(original[1])
    document.querySelector('#woven-zero').textContent = String(actual[0])
    document.querySelector('#woven-two').textContent = String(actual[1])
    targetCode.textContent = source
    wovenCode.textContent = woven
    results.hidden = false
    status.textContent = 'Compiled and executed in this browser.'
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    const cause = error instanceof Error ? error.cause : undefined
    status.textContent = cause instanceof Error ? `${message}\n${cause.message}` : message
    console.error(error)
  } finally {
    runButton.disabled = false
  }
}

runButton.addEventListener('click', compileAndRun)
