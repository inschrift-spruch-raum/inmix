# 整体验收：拆分后是同一个产品

本页是最终验收口径。P01 先记录同一 Oxc 版本下的原包结果，各工作包自检，P06 用最终源码和重新打包结果串联。首版的[平台验证记录](../mixin-js/verification.md)提供场景与预期；本轮实测见[拆分验收记录](verification.md)。

| 要求 | 所属工作包 | 必须有的结果 |
| --- | --- | --- |
| S1 内部拆分 | [P02](tasks/02-foundation.md)–[P06](tasks/06-delivery.md) | [V1](#v1-结构与工具链)：内部职责独立、依赖无环、只有一个公开根入口。 |
| S2 行为等价 | [P01 基线](tasks/01-baseline.md)、[P03 声明](tasks/03-declarations.md)、[P04 选择](tasks/04-selection.md)、[P05 织入](tasks/05-weaving.md) | [V2](#v2-公开接口与对比口径)、[V3–V5](#行为对照)：原 R1–R11 不删减，复用原 A01–A12。 |
| S3 质量门槛 | [P02](tasks/02-foundation.md)–[P06](tasks/06-delivery.md) | [V1](#v1-结构与工具链)：标准脚本无豁免通过，未放宽规则。 |
| S4 成品兼容 | [P01](tasks/01-baseline.md)、[P06](tasks/06-delivery.md) | [V2](#v2-公开接口与对比口径)、[V6](#v6-真实平台与本地交付)：根包形状和支持平台不变。 |
| S5 实施与证据 | [P01](tasks/01-baseline.md)、[P06](tasks/06-delivery.md) | [V6](#v6-真实平台与本地交付)：保留代表性测试，归档证据和双语文档，不触发远程发布。 |

## V1 结构与工具链

- 按[归属表](design/architecture.md#源码迁移归属)核查：原入口不保留业务实现；无重复 parser、选择过程、类、加载集合或回调协议；内部不依赖根入口。用 TypeScript 的模块解析建立 `src` 内相对导入、既有 `#src/*` 别名和重导出图（包括类型导入；外部包视作叶子），检查不存在环或附加发布子路径。通过回看差异确认规则计算、求值和应用顺序没有被顺手重写。
- 对照 [现有脚本](../../../package.json)、[构建配置](../../../tsdown.config.ts)与[发布工作流](../../../.github/workflows/release.yml)。重新执行以下命令（P06 最终运行；只在临时目录为消费验证安装打包结果）：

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

- lint 原命令零错误、零警告，新源码文件满足现有 350 行限制。途中如果兼容旧入口，只允许它原有的这一条；末端不能传 `-A`、改配置或用禁用注释。工具链、锁文件、包清单、构建配置和工作流应与基线一致。

## V2 公开接口与对比口径

- 基线和候选用独立项目安装各自 tarball；分别装同一 registry peer，用相同逻辑文件名、文本、transform 选项与插件顺序执行。比对根值导出列表、标记运行时错误、`createMixinPlugin(loaded)` 同步和清单重载异步、`LoadedMixins` 不可伪造且成功集合可复用；保持 `./package.json`，任何内部路径不加入 `exports`。
- 用 TypeScript 编译器查看两个归档的根声明导出，核对全部公开类型和值名，不能删掉类型或公开内部类型。用 TypeScript 6 的标准装饰器、`NodeNext`、`strict`、`exactOptionalPropertyTypes` 编译同一份消费端：覆盖两个工厂、声明选项、`InjectionContext` 非泛型且只读、`ReturnSignal` 载荷和 void 返回限制。用临时 `@ts-expect-error` 证明旧泛型和写入等无效用法仍拒绝。
- 优先严格比较相同输入的 Oxc 生成代码、公开诊断字段和源映射，以及执行值、异常与副作用序列；仅去掉临时宿主绝对路径、构建器内部文件名或 JS `Error.stack` 栈行等非合同值。比较 `MixinError` 的原类身份与 `cause` 链、`issues` 顺序和实际范围，不用比较堆栈文本替代。若出现代码或映射差异必须解释验证，不能直接更新快照。库 bundle 哈希、内部辅助函数名和 d.ts 排版不是交付合同。

## 行为对照

同一组 fixture 先验证原[验收清单](../mixin-js/acceptance.md)已有的预期，再对照拆分前后。下面列明对迁移敏感的场景与检查责任；不把列表中的简述当作替代原清单。

### V3 声明、加载与目标搜索（原 A01–A04、A10、A12）

- JS/TS 声明，内存和授权 URL，所有选择器带原定位；顶层副作用/假标记未执行，显式 reader 缺失、拒绝、abort、重复源或错误装饰器不交付集合。两个工厂的规则、顺序和诊断等价；同名其它模块不被选中。
- 用[原案例](../mixin-js/design/declarations.md#切片注入点-id-与局部捕获)的同类目标重新执行注入回调与成员及参数改写的组合：至少含一次范围外同形调用、两次范围内共享 ID、一条匿名点；检查切片端点包含、范围内 ordinal 与所有点的 `require/expect`，用 `ModifyArg` 重用该范围。验证未命中、同点重复及坏切片不会被 `require: 0` 吞掉。
- 复验具名、默认、命名空间导入重基；shorthand 和内部同名遮蔽、相同优先级稳定顺序。模块/参数/局部同名时裸全局不得误配，`globalThis` 自身也按词法解析；构建时不存在的宿主名称，运行时提供后正常访问。

### V4 回调、改写和成员（原 A05–A07、A11–A12）

- 保留两条现有测试的观察结果：返回/不返回信号分别得 `5` 和 `8`；调用改写结果 `26`，跟踪为 `lookup → a → b → receiver:3`。临时用例加 `HEAD`/`RETURN`/`TAIL`/调用前观察，默认参数和入口实参分开、`return ++total` 只求值一次、循环解构/catch/var/TDZ/switch、并发局部快照不串。
- 无值、带值与允许的 `undefined` 信号，普通返回和同形对象，sync/async/拒绝，派生构造器 `super()`；覆盖处理函数 `finally` 覆写、丢弃另一个信号后保持待返回的 `11`，以及目标自己的 `finally` 正常覆盖。
- `Redirect`、`ModifyArg`、`ModifyArgs`、`ModifyVariable`、`ModifyConstant` 全部运行；调用前观察和不同参数修改可以组合，重叠项拒绝，保留 getter、receiver、实参求值顺序与短路/`await`。`Shadow`/`Unique`/`Overwrite`/`Accessor`/`Invoker` 全部运行，保持真实 `#` 私有名、旧目标外壳、readonly 限制、桥名及覆盖冲突。

### V5 原子性与源码保真（原 A02、A04、A05、A09）

- 串联原生 Oxc、Mixin、检查 Program/语义的后续 pass、官方 TS pass；验证 TS Mixin 作用于 JS 后没有遗留类型/标记，TS 目标 lowering 后可执行。先故意造成晚出现的规则失败并验证无部分产物、无下游 pass，之后复用同一集合和插件进行成功变换。Oxc 自己的源语法错误仍走原本的结果字段。
- 验证真实源映射：原目标含非 ASCII（包含代理对的字符），对保留标识符比较零基 UTF-16 目标列；只映射目标原文、不伪造 Mixin 来源。原注释、非 Mixin 装饰器按原 Oxc 行为保留。

## V6 真实平台与本地交付

- 用新消费目录安装 tarball，禁用安装脚本仍可用，不软链接项目。核对归档仍仅有包清单、许可证、双语 README、JS 和其类型声明；无源码、临时探针、内部路径或未随包文件的引用。Node **22.19+ 的 22.x** 与 **24** 均跑代表性行为矩阵，其中一次通过明确授权的 `file:` reader 加载。
- 用 Chromium 和临时打包宿主验证**生产束**实际浏览器运行。在 COOP/COEP 打开的页面检查 `crossOriginIsolated`、`SharedArrayBuffer`、WASI worker 和 WASM 资产实际加载，再分别跑同源、CORS 放行和 CORS 拒绝的读取；另用不隔离页面核对预检失败。运行产物验证经典脚本的全局 `let` 与 `globalThis` 同名属性不同、裸调用与显式 receiver 不换义。
- 保留仅两条公开成功测试，按相同口径重算 `T / (P + T)`（包含测试辅助代码；排除注释、空行、第三方、生成文件）；不增加永久的边界/失败套件，理想 ≤15%、硬上限 30%。
- 对照[原范围](../mixin-js/README.md#原始需求与约束)和 A08；最终记录包、工具/平台版本、检查日志、相对基线结果、任何已识别的既有问题及其影响。更新双语说明和源码布局，清理本轮临时探针，保留可安装的本地 tarball。不提交远端发布操作。

## 风险与处理

| 风险 | 验证及责任 |
| --- | --- |
| 拆了 `LoadedMixins` 值身份或类型，工作区链接掩盖问题 | P01/P06 分别从归档安装，V2 查两入口、类型和伪造拒绝，V6 查真实消费。 |
| 依赖循环因同文件原来可见而被掩盖；文件加导入后再次超行 | P02–P05 依[去环说明](design/architecture.md#已识别的去环点)做逐步静态检查，P06 以标准 lint 和打包作为最终证据。 |
| 源码看似等价，但绑定、求值、诊断位置或 Oxc 重建漂移 | P03–P05 用 P01 的输入同时比运行值、顺序、错误链及源映射，V3–V5 过集成。 |
| 平台可用性依赖隔离、浏览器缓存和 Worker 资产 | P06 以干净安装和明确不同的隔离宿主取证；不以 Vite 开发服务、仅编译过或 Node 通过替代 Chromium 真运行。 |
