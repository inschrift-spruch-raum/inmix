# Node.js and Web examples / Node.js 与 Web 示例

Both examples weave the same [TypeScript counter](shared/game/counter.ts) with
the same [Inmix rules](shared/rules/counter.inmix.ts). Node.js reads the files
from disk; the browser fetches them from the local Vite server. The rule file is
loaded as **text**, never imported at runtime.

两个示例对同一份[计数器目标](shared/game/counter.ts)应用同一份
[Inmix 声明](shared/rules/counter.inmix.ts)。Node.js 从磁盘读取，Web 从同源 Vite 服务器读取；声明文件始终作为**源码文本**加载，不在运行时导入。

## Prepare / 准备

Run the commands from the repository root. Use Node.js 22.19+ on the 22.x line
or Node.js 24+, with pnpm.

在仓库根目录执行命令。需要 Node.js 22.19 或之后的 22.x，或 Node.js
24+，以及 pnpm。

```sh
pnpm install --frozen-lockfile
pnpm run build
```

## Node.js

```sh
node examples/node/run.mjs
```

[The Node.js entry](node/run.mjs) calls `loadInmixes`, creates a plugin from the
loaded set, then runs Oxc and imports the resulting ESM using a `data:` URL.
Nothing is written back to the input files.

[Node.js 入口](node/run.mjs)先显式调用
`loadInmixes`，再用加载结果创建插件，最后让 Oxc 织入并通过 `data:`
URL 执行 ESM 产物。不会写回任何输入文件。

## Web

```sh
pnpm dlx vite@8.4.6 --config examples/web/vite.config.mjs
```

Open <http://127.0.0.1:5173/> and click **Compile and run**.
[The browser entry](web/main.mjs) uses the async
`createInmixPlugin({ sources, read })` overload, fetches text from the same
origin, and runs the generated JavaScript using a Blob URL. The page also
displays the original TypeScript and the woven JavaScript.

打开 <http://127.0.0.1:5173/>，点击 **Compile and
run**。[浏览器入口](web/main.mjs)通过异步工厂
`createInmixPlugin({ sources, read })` 同源读取文本，使用 Blob
URL 执行生成的 JavaScript。页面也会显示原始 TypeScript 和织入后的 JavaScript。

To check the production build locally / 本地验证生产构建：

```sh
pnpm dlx vite@8.4.6 build --config examples/web/vite.config.mjs
pnpm dlx vite@8.4.6 preview --config examples/web/vite.config.mjs
```

The preview is at <http://127.0.0.1:4173/>.
[The Vite config](web/vite.config.mjs) serves the shared files as untouched
assets and sets `Cross-Origin-Opener-Policy: same-origin` and
`Cross-Origin-Embedder-Policy: require-corp` on both servers. Oxc needs
`crossOriginIsolated` and `SharedArrayBuffer` for WebAssembly threads. Do not
open the HTML through `file:`. A deployment must serve the built directory over
HTTPS (or loopback HTTP for local testing), with those headers and the emitted
WASM and worker files.

预览地址为
<http://127.0.0.1:4173/>。[Vite 配置](web/vite.config.mjs)以静态资源原样提供共享源码，并为开发和预览服务器配置 COOP/COEP。Oxc 的 WebAssembly 线程需要
`crossOriginIsolated` 和 `SharedArrayBuffer`，不能用 `file:`
直接打开页面；部署时需用 HTTPS 提供构建目录、隔离响应头及生成的 WASM 和 worker 文件（本地可用回环 HTTP）。

## Expected results / 预期结果

| Call / 调用 | Original / 原始 | Woven / 织入后 |
| ----------- | --------------: | -------------: |
| `tick(0)`   |               6 |              5 |
| `tick(2)`   |               9 |             10 |

Each column runs both calls in order on a new counter initialized to `5`.
`Shadow` binds `#count`, so the `HEAD` callback can return it without changing
the counter for `tick(0)`. For `tick(2)`, `ModifyArg` doubles the argument
before `add`; the original `+ 1` still applies. Both hosts run the Inmix plugin
**before** Oxc removes TypeScript types.

每一列都从新的计数器 `5` 开始，按表的顺序执行两次调用。`Shadow` 绑定
`#count`，让 `HEAD` 回调直接返回当前值：`tick(0)` 不再改变计数。`tick(2)`
则在调用 `add` 前将参数加倍，原逻辑中的 `+ 1`
仍会执行。两个宿主都先织入 Inmix，再由 Oxc 去掉 TypeScript 类型。

Only run generated modules from trusted inputs. These examples execute the
output; they are not a sandbox.

只执行来自可信输入的生成模块。这些示例会直接执行产物，并不提供沙箱。
