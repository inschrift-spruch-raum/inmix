# 内部源码拆分验收记录

对照的是拆分前 `7f4143a` 的成品和本轮最终打包成品。两份 tarball 分别装进独立 npm 项目，均禁用安装脚本，未链接仓库源码，使用 registry 版本 `oxc-transformer@0.2.5`。本记录是对[本轮验收清单](acceptance.md)的实测；不改动[首版记录](../mixin-js/verification.md)。

## 工具链与架构（V1）

使用 Node 24.21.0、pnpm 11.7.0、TypeScript 6.0.3、tsdown 0.22.14。以下命令均成功，标准 lint 未加参数、未改变规则，报告 **0 错误、0 警告**；两条集成测试均通过。

```sh
pnpm install --frozen-lockfile
pnpm run fmt:check
pnpm run lint
pnpm exec tsc --noEmit
pnpm test
pnpm run build
pnpm pack --pack-destination dist
git diff --check
```

- TypeScript 模块解析核对了 29 个产品模块以及 154 条去重的内部导入/重导出边（包含类型边）。全部模块可从唯一根入口到达；没有循环，没有内部回导根入口。格式化后最大文件 348 行，符合现有 350 行限制。
- 复核了移出的声明，规则、求值和应用顺序仍为原实现。接口边界只收窄实际所需的数据：AST 字面量参数、原目标目录与名称分配、扫描阶段的声明错误报告；没有新增标记类、加载集合或信号协议。包清单、依赖、锁文件、工具链配置、工作流和已有永久测试均未改动。

## 公开接口与行为（V2–V5）

- 两包的类型根导出均为 **52 个**，其中 **18 个**是运行时导出；标记执行报错，保留原装饰器标记和错误类身份、同步/异步工厂、冻结目标列表及拒绝伪造 `LoadedMixins`。包只导出根和 `./package.json`，产物没有指向内部源文件的导入。
- 同一消费端用标准装饰器、`NodeNext`、`strict` 和 `exactOptionalPropertyTypes` 验证了两种工厂、声明选项、非泛型只读 `InjectionContext` 和同步/异步返回信号；带 `@ts-expect-error` 的旧泛型、写快照、取消、错误载荷及 `void` 返回均被拒绝。
- Node 22.24.0 与 24.21.0 各运行一遍原包和最终包；每个平台的 100 项观测和独立 smoke 快照均逐字节一致。记录比较生成代码、源映射、诊断字段与 cause、运行值和执行轨迹；不比较 JS 堆栈路径等非合同值，不比较库 bundle 排版。

| 对照范围 | 核对的实际输入和结果 |
| --- | --- |
| A01、A03、A04：加载与绑定 | JS/TS 声明，两个工厂，授权 `file:` reader，所列 JS 和 TS 目标、不相关的同名类。验证别名、重复清单、缺 reader、读取异常/取消、原始声明语法、禁止执行顶层代码；具名/默认/命名空间导入重基及 shorthand 同名遮蔽；同优先级按源顺序。 |
| A10：切片和点 ID | 选点前后均有同形调用；两个端点都命中，共享 ID、匿名 `RETURN`、范围内 ordinal、缺省切片及同一范围的 `ModifyArg`。比较零命中、重复点、缺失或多命中边界、逆序，以及点 ID、切片 ID、source/target 位置。 |
| A05、A11：回调与局部值 | 覆盖 `HEAD`、`TAIL`、`RETURN`、调用前观察；区分默认实参、当前参数绑定及局部快照；覆盖循环解构、catch、var 和 TDZ/switch。并发执行的快照按各自激活保留，`return ++total` 只求值一次；同步/异步的待返回 `11` 保留，普通 `finally` 返回、目标 `finally`、空值、合法 `undefined`、异步拒绝与派生 `super()` 顺序不变。 |
| A06、A07：表达式与成员 | 五种表达式改写全部执行；观察与同调用参数修改可组合，保留 getter、receiver、实参先后、短路和 `await`，重叠、spread 与非法数组被拒。真实 `#` 字段绑定、同名私有辅助方法、覆盖外壳、Accessor/Invoker 及 readonly/重复桥/覆盖冲突与原包一致。 |
| A02、A04、A09：原子性与源码 | 先规划前一条规则，再让后条规则失败：调用前捕获的原 Program 不变，后置 pass 未运行；同一个插件可成功复用，后置 pass 见到更新的 Program 和语义，新代码可执行。原生语法错误仍进入 Oxc `errors`；TS lowering 正常，映射只指向目标原文，以代理对检验零基 UTF-16 列，保留原注释及非 Mixin 装饰器。 |
| A12：全局形状 | 编译时未提供全局，运行时才赋值；模块函数、参数、导入、局部同名时不误配，目标遮蔽报错。裸调用 receiver 为 `undefined`，显式 `globalThis` 保留 receiver；getter 和实参没有额外求值。 |

## 平台、分发与范围（V6）

- Chromium 158.0.8127.18（Playwright 1.65.0，Vite 8.4.6 生产束）：带 COOP/COEP 的预览页为 `crossOriginIsolated` 且有 `SharedArrayBuffer`，实际 WASM 和 worker 资产均返回 200，并观测到活跃 worker。两个成品的生成结果与轨迹一致；同源与显式 CORS 跨源读成功，无 CORS 的拒绝保留原 cause；不隔离页在加载前预检失败。
- 浏览器产物执行后，经典脚本 `let` 从 `10` 变为 `12`，同名 `globalThis` 属性仍为 `99`；裸调用与显式全局对象调用 receiver 不混淆。切片内 `step` 和 `exit` 捕获分别为 `5`、`6`，读取原私有字段为 `3`。
- [原有两条成功测试](../../../tests/index.test.ts)保留：信号/不发信号结果为 `5`、`8`；调用改写结果为 `26`、顺序为 `lookup → a → b → receiver:3`。去掉空行、注释、生成文件和第三方代码，产品有效行约 5,975，测试及其辅助有效行 103；`103 / (5975 + 103) = 1.69%`。未增永久失败/边界测试。
- 范围按 A08 复核：只有内部拆分；没有新增运行时注册、子路径导出、宿主适配、DSL 或依赖。Node 的 WASI 实验性提示不影响验收，浏览器仍要求原有的跨域隔离配置。未观察到已验证行为的差异。

### 本地成品

- [mixin-js-0.0.1.tgz](../../../dist/mixin-js-0.0.1.tgz)，无需安装时构建。归档内容只有 `lib/index.js`、`lib/index.d.ts`、`package.json`、`LICENSE`、`README.md` 和 `README.zh.md`；英语和中文说明相互链接，仓库导航不指向不存在的归档文件。
- 此归档的 SHA-256：`7bce0273ecf018d4efdb2827eaac0251b6fd11cb91cbeebaad604782ed7b78ec`。
- 临时消费项目与探针不进入仓库或包；本次只交付本地文件，未发布、打标签或推送。
