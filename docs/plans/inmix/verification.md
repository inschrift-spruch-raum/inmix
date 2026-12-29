# 实施验收记录

验收对象：改名前的首版本地 tarball（版本 `0.0.1`），peer 为注册表中的 `oxc-transformer@0.2.5`。记录描述当时的结果，其中本项目术语已按现名统一。产品源码当时仅有一个入口；未变更工具链配置或关闭仓库规则。此记录补充[验收清单](acceptance.md)，不改变其中的契约。

## 仓库检查

在 Windows 运行，使用 pnpm 11.7.0、TypeScript 6.0.3、Vitest 4.1.11 和 tsdown 0.22.14。

| 检查 | 实测结果 |
| --- | --- |
| `pnpm install --frozen-lockfile` | 通过，锁文件无本地依赖。 |
| `pnpm run fmt:check`、`pnpm exec tsc --noEmit --pretty false` | 通过。 |
| `pnpm run lint` | 仅 `eslint(max-lines)`，符合单文件约束下的明确豁免；命令原样退出 1。 |
| `pnpm run lint -A eslint/max-lines` | 零错误、零警告；豁免仅用于本次命令。 |
| `pnpm test` | 2 个测试通过：TS 声明向 JS 私有成员织入返回信号；通过快捷工厂在 TS 目标中改写参数并保留求值顺序和 receiver。 |
| `pnpm run build`、`pnpm pack --pack-destination dist`、`git diff --check` | 通过。 |

按非空且非注释的物理行计，永久测试 103 行，产品实现 5257 行，比例约 1.96%，低于 15% 目标和 30% 上限。矩阵边界用例在工作区外用临时宿主运行，未加为永久端到端套件。

## 产物与平台

- 当时生成的本地归档 仅含根包清单、`LICENSE`、两份 README 和 `lib/index.js` / `lib/index.d.ts`。在隔离目录用 `npm install --ignore-scripts <tarball> oxc-transformer@0.2.5` 消费；根入口和 `main` / `types` 对齐，不链接仓库 `src`，不依赖安装脚本。保留 `private: true`，未发布、推送或打标签。
- Node.js **22.24.0** 与 **24.21.0** 各运行一遍相同的行为矩阵，包含实际本地授权 `file:` reader 和两个加载入口。`NodeNext`、`strict`、`exactOptionalPropertyTypes` 的外部 TypeScript 项目编译成功；使用 `@ts-expect-error` 检查了旧泛型上下文、控制方法、局部写入和不相容载荷确实被拒绝。
- Vite **8.4.6** 构建生产束，Playwright **1.65.0** 驱动 Chromium **158.0.8127.18**。在真实跨源隔离页面，加载 browser WASI 入口，`.wasm` 与 `wasi-worker-browser-*.js` 均为 HTTP 200，实际启动 Worker。验证同源、明确放行的跨源 Fetch 和拒绝的 CORS 请求；在不带 COOP/COEP 的页面单独验证隔离预检失败。已织入 ESM 通过 Blob URL 独立执行。
- 使用原目标含 `🦊` 的片段检查原变量从生成位置 `(1, 13)` 映射到 `game/positions.js` 的 `(0, 31)`（零基 UTF-16）；源列表和原文只有目标。保留原注释、类和方法上非 Inmix 的装饰器，TS 目标再接官方 TS pass。未将合成代码标为 Inmix 原文。

## 行为核对

| 条目 | 验收证据 |
| --- | --- |
| A01 完整链路 | 同一清单含两份目标规则，文件与内存 reader、两种入口和无关模块均已运行。组合 fixture 保留真实 `#base`，第一次切片内观察收到 `checkpoint, 2`，退出观察收到 `exit, 3`，副作用实参从 `2` 改为 `3`，原 `tick()` 返回 `3`。JS 产物不导入声明和本库。 |
| A02 Oxc 与失败边界 | 串联观测插件、TS pass 和原生 AST。语法错误留在 Oxc `errors`；缺失必需方法拒绝且后续插件不运行，`cause` 中获取 Inmix 诊断；重新变换不受失败影响。 |
| A03 声明与加载 | 验证导入别名、未执行顶层副作用、重复 ID、无 reader、原始读取异常和取消。直接/嵌套/存放/`await`/spread 形式按规则接受或拒绝；旧 `cancellable` 被拒。 |
| A04 选择绑定与组合 | 执行跨目录的 named/default/namespace 导入、shorthand 和内层遮蔽、优先级和同优先级清单顺序；核对越根、缺目标、目标歧义和选点计数。 |
| A05 回调与时序 | 执行 `HEAD` / `RETURN` / `TAIL` / 调用前观察、无值/带值信号、普通返回、同步/异步与构造器用例。回归检查：回调的 `finally` 内构造另一个但被丢弃的信号时，同步及异步目标都保留第一个待返回的 `11`；目标自己的 `finally` 仍可覆盖返回。 |
| A06 表达式改写 | 执行五种改写、同调用组合和冲突，验证 getter、receiver、参数先后、非法数组、spread、短路和 `await`。 |
| A07 成员规则 | 执行真实私有 `Shadow`、不互相冲突的 `Unique`、`Overwrite`、`Accessor`、`Invoker`；验证 readonly、桥名及覆盖/注入冲突。 |
| A08 范围核对 | 对照[需求与范围](README.md)和[架构取舍](design/architecture.md)。仍使用原生插件、源码选择、浅只读上下文和直接返回信号，没有引入运行时注册器或 JVM 兼容。 |
| A09 平台与打包 | 见上节：同一产品安装包在两个受支持 Node 发行线和一个实际浏览器宿主消费。 |
| A10 点 ID 与切片 | 检查重复 ID 和锚点、错误切片、包含端点、范围内歧义和诊断。在默认切片中两次命中共享 `repeat`，匿名 `TAIL` 得到 `undefined`；同一范围首个 `ModifyArg` 将 `2` 改成 `20`，切片外 `1` 不变。 |
| A11 局部捕获 | 检查实际入口实参与默认值、`return ++total` 的捕获顺序、函数级 `var`、循环解构、catch、TDZ 和 `switch` 入口。 |
| A12 运行时全局 | Node 检查裸调用、`globalThis`、同名词法绑定、编译时缺值和执行期行为。Chromium 经典脚本的全局 `let` 从 `10` 写到 `12`，同名全局对象属性仍是 `99`；运行产物时裸调用 `this === undefined`，显式 `globalThis` 调用的 Redirect 收到全局 receiver，getter 一次、原函数未被调用。 |

可从 [README 示例](../../../README.zh.md) 重跑 `Return(value)`、局部捕获和读源流程；在浏览器对照 [上游 Browser 说明](https://www.npmjs.com/package/oxc-transformer/v/0.2.5#browser) 提供 Worker 与 WASM 资产。以上结果不扩展到未验证的浏览器、打包器或新的上游版本。
