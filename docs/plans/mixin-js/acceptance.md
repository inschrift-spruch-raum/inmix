# 整体验收

以下均为**实施后的完成条件**，编写本计划时未执行这些产品用例。通过每个实施包还不够；最后由 P07 用成品串联验证。对于暂不保留的失败/边界用例，用受控临时 fixture、直接命令或记录可执行复现核对，验收完清理临时程序，而不是删掉行为。

| 需求/约束 | 工作包 | 必须取得的证据 |
| --- | --- | --- |
| R1 JS 版定向 Mixin | [P03](tasks/03-weaving.md)、[P04](tasks/04-inject.md)、[P05](tasks/05-operations.md)、[P06](tasks/06-members.md)、[P07](tasks/07-delivery.md) | [A01](#a01-完整用户链路)、[A04](#a04-选择绑定与组合)、[A05](#a05-回调注入与时序)、[A06](#a06-表达式注入器与求值顺序)、[A07](#a07-成员规则与真实私有名) |
| R2 指定 Oxc 前置 | [P01](tasks/01-foundation.md)、[P03](tasks/03-weaving.md)、[P07](tasks/07-delivery.md) | [A02](#a02-指定依赖与失败边界)、[A09](#a09-真实平台构建与分发) |
| R3 类似 Mixin 的装饰器注入器 | [P02](tasks/02-loading.md)、[P04](tasks/04-inject.md)、[P05](tasks/05-operations.md)、[P06](tasks/06-members.md) | [A03](#a03-声明和加载)、[A05](#a05-回调注入与时序)、[A06](#a06-表达式注入器与求值顺序)、[A07](#a07-成员规则与真实私有名) |
| R4 加载函数与原生插件 | [P02](tasks/02-loading.md)、[P03](tasks/03-weaving.md)、[P07](tasks/07-delivery.md) | [A01](#a01-完整用户链路)、[A03](#a03-声明和加载)、[A09](#a09-真实平台构建与分发) |
| R5 参考而非照搬、R6 无人参与规划 | [架构取舍](design/architecture.md)、[P07](tasks/07-delivery.md) | [A08](#a08-独立规划与范围核对) |
| R7 函数返回类型与直接返回信号 | [P02](tasks/02-loading.md)、[P04](tasks/04-inject.md)、[P07](tasks/07-delivery.md) | [A03](#a03-声明和加载)、[A05](#a05-回调注入与时序)、[A09](#a09-真实平台构建与分发) |
| R8 局部变量捕获 | [P02](tasks/02-loading.md)、[P03](tasks/03-weaving.md)、[P04](tasks/04-inject.md)、[P07](tasks/07-delivery.md) | [A11](#a11-局部变量捕获)、[A01](#a01-完整用户链路) |
| R9 注入点 ID | [P02](tasks/02-loading.md)、[P03](tasks/03-weaving.md)、[P04](tasks/04-inject.md)、[P05](tasks/05-operations.md) | [A10](#a10-注入点-id-与切片搜索) |
| R10 `@Slice` 搜索范围 | [P02](tasks/02-loading.md)、[P03](tasks/03-weaving.md)、[P05](tasks/05-operations.md)、[P07](tasks/07-delivery.md) | [A10](#a10-注入点-id-与切片搜索)、[A01](#a01-完整用户链路) |
| R11 运行时全局变量与函数 | [P02](tasks/02-loading.md)、[P03](tasks/03-weaving.md)、[P05](tasks/05-operations.md)、[P07](tasks/07-delivery.md) | [A12](#a12-运行时全局变量与函数)、[A01](#a01-完整用户链路) |

## A01 完整用户链路

同一编译调用使用内存或授权读取的独立 Mixin 模块，为 `game/counter.js` 与另一 TS 文件提供规则，相邻有同名但不同模块的类。使用 [两种工厂用法](design/loading.md) 分别对同一输入调用原生 Oxc `transform`，完整覆盖 `targetModules`，确认代码、诊断和可观察结果等价。组合一个观察回调、一个参数或调用改写及一个成员绑定；再跑未列入模块的文件，结果仅受宿主 Oxc 的正常解析/生成影响。产物由独立宿主运行，目标模块不依赖 Mixin 文件、`mixin-js`、运行时 registry、hook 或执行器；显式迁移的一般 ESM 依赖仍可解析。

将 [切片与局部捕获示例](design/declarations.md#切片注入点-id-与局部捕获) 分别经两种入口运行：只有所选的 `checkpoint` 和 `RETURN` 调用全局 `traceTick`，点 ID 和局部值完全相同；未选路径及目标原返回值不变。已有 `Return(value)` 提前返回案例仍须通过。

## A02 指定依赖与失败边界

锁文件和 tarball 消费者解析到 registry 中同一个 `oxc-transformer@0.2.5` peer，公开类型与插件形状一致；加载和织入均不依赖已移除的独立解析、分析或生成入口。真实编译串联 Mixin 插件、观测 pass 和 TS lowering：成功时后续插件看到织入 Program 及更新的语义；把必需方法改名后 Mixin 插件拒绝，后续 pass 不运行、没有部分 code，cause 含 `MATCH_COUNT` 和双侧定位；语法错误仍由 Oxc 放入 `errors`。业务失败不能靠 warning 继续生成。

## A03 声明和加载

用普通 TS 工具类型检查声明示例（无需 legacy 开关）并解析相应 JS 示例。核对具名 import 别名、JS/TS 正向加载、多来源确定顺序，加载时文件中的非法副作用不发生。分别验证非法装饰器选项/运行表达式、假标记、重复 ID、读取拒绝、URL 无 reader、abort、无法解析文本都能得到原因且没有半可用集合。Web CORS 和 WASM 条件见 A09。

用 TS Mixin 额外核对首段插件能读取标记及原始位置、末段插件只看到去类型的处理函数并能解析实际值 import。把该片段合入 JS 目标后仍引用正确的导入，不出现 Mixin 标记或类型节点；声明生成的字符串不交付、不执行。

检查 TS 可显式声明 `void | ReturnSignal<T>`（async 用 `Promise<...>`）或推断处理函数的返回类型；载荷与处理函数注解不相容或显式 `void` 却返回信号时，TS 类型检查失败。确认 `InjectionContext` 无泛型、没有控制方法，`cancellable` 被拒绝。`Return` 的具名导入别名能通过加载；存储信号、跨嵌套函数、在非 `Inject` 规则使用及其它非直接形式须在加载阶段报告信号位置。无类型注解的 JS 示例同样能加载和发出有效信号。

## A04 选择、绑定与组合

核对精确模块、静态/实例/访问器、顶层函数，验证多点 default、`ordinal: 0`、`expect` 超/少、零匹配可选与歧义未被吞。优先级并列用来源顺序，与重复运行、并发复用无关。混入跨目录相对 import、同名 alias/局部/未解析全局与具名/namespace 引用；比对原 bind 与产物结果，验证闭包、越根、目标遮蔽及重复编辑诊断。失败 fixture 对比原 Program 未被本插件改动，结果不存在部分注入；JS 字符坐标用包含代理对的输入直接定位。

## A05 回调注入与时序

- 用日志证明 HEAD 在参数初始化之后；核对 `ctx.args` 的缺参与默认、只读 `ctx.returnValue` 的原值、返回表达式单次求值、RETURN 与 TAIL 的区别、调用前观察以及内层函数 return 不误选。
- 对无值目标执行 `Return()`；对带值目标执行 `Return(value)` 及允许 `undefined` 时的 `Return(undefined)`。确认首个有效信号跳过同点后续回调，从当前目标路径返回；不发信号的 `return false`、相似对象或其他同名函数的返回不改变目标行为，不读取普通返回值属性。RETURN 替换时，原表达式仍先求值一次；无信号仍保留原结果。产物不导入 `mixin-js`。
- 执行同步/异步观察与异步返回信号，检查 Promise 返回、顺序与拒绝传播。用两个用例分别验证：处理函数的 `finally` 改成普通返回时目标继续；目标的 `finally` 仍可覆盖信号给出的返回值。在基类和合法派生 `super()` 后观察 receiver；对信号不适用的构造器、调用前观察、无值/有值类型冲突、不确定构造器形态、错误 async 配对和生成器，在变换期诊断。

## A06 表达式注入器与求值顺序

分别执行六类注入器中的五种表达式改写：Redirect 读取 getter、求值实参、用 handler 替换原调用；ModifyArg 按实参位置保留左右顺序；ModifyArgs 原实参只执行一次且保留 `this`，非法返回数组不调用原函数；ModifyVariable 改初始化和简单赋值，保留原绑定；ModifyConstant 改值而不改字符串 directive、键、类型或其它作用域。对同一调用验证观察与参数修改可组合、两个不同参数可叠加、同参数或整调用冲突。另验证 spread/optional 等不可重写形状、`await` 和短路不被无意挪动。

## A07 成员规则与真实私有名

执行 Shadow 访问原 `#` 字段，Unique 给两个同名 Mixin 辅助函数分配不同私有名，Overwrite 保留同名方法外壳而替换 body，Accessor 与 Invoker 在产物上读取/写入字段和转发方法并保留 receiver。确认没有字符串私有键/原型挂载。验证无此原成员/静态性错配、readonly 写入、重复桥名与同一方法覆盖+注入都明确失败；启动宿主能理解新增桥的类型限制。

## A08 独立规划与范围核对

对照 [原始需求](README.md#原始需求与约束) 和 [独立取舍](design/architecture.md#与参考基线不同的决定)，不是照抄历史 scope/ADR，也不是用某一个 HEAD 例子代替完整注入器矩阵。路线图每项设计有归属任务与行为验证，不需用户逐项决策或审批；规划完成时只新增或修订计划文档，不执行依赖安装、产品改动或发布。

## A09 真实平台、构建与分发

- Node 22.19+（22.x）和 24 的隔离消费者用本地授权 file reader；Chromium 用启用 COOP/COEP、`crossOriginIsolated`、`SharedArrayBuffer` 和 WASM threads 的临时宿主，检查 WASM 与 worker bundle 路径。分别验证同源、允许 CORS 的跨源读取，以及拒绝时的可诊断错误；不把 CORS 放行等同跨源隔离。记录所用 bundler、浏览器和 Node 版本，不承诺所有宿主等价。
- 打开可选 sourcemap 后用原目标非 ASCII 坐标定位保留代码，检查合成内容没有假的 Mixin 来源；原注释与非 Mixin 装饰器按 Oxc 限制传递。证明 JS 目标接收 TS Mixin 后不残留类型/标记；TS 目标后接官方 TS pass 得到可执行的 ESM。
- 使用 [现有脚本](../../../package.json) 和 [工作流中的打包命令](../../../.github/workflows/release.yml)；这些入口已从配置核对，具体运行在实现完成后：

  ```sh
  pnpm install --frozen-lockfile
  pnpm run fmt:check
  pnpm run lint
  pnpm test
  pnpm run build
  pnpm pack --pack-destination dist
  ```

- 在干净消费者中安装生产 tarball 和 Oxc peer，检查根 ESM 导出（包括 `Slice`）、`InjectionContext` 和装饰器选项类型、LICENSE 与双语 README，不发生 build-on-install，不依赖原仓库 `src`。运行前述成品案例，核对测试有效行统计（理想 ≤15%，硬上限 30%）和双语说明、JSDoc 实际一致。交付本地可安装 artifact 与证据；不将 GitHub release 或 npm 上架当作规划授权。

## A10 注入点 ID 与切片搜索

- 用单个 `Inject` 的多条 `At` 验证回调收到各自的 `ctx.pointId`，同一选择器多命中共享 ID，未命名得到 `undefined`；不同规则复用 ID 合法。重复 ID、空 `at` 数组、无依附规则的 `@Slice`、未知或重复切片 ID 在加载期拒绝。
- 准备切片前、内、后的同形调用，检查具名、默认和无切片路径、起止边界包含，以及省略边界和边界自己的 `ordinal`。验证范围内 `ordinal: 0` 命中的是范围内第一个，而不是全函数第一个；两条选择器的命中按整规则 `require` / `expect` 计数。用 `ModifyArg` 再验证同一搜索过程也用于表达式改写。
- 对无匹配或多匹配边界、逆序区间、两条 `At` 选择同一点、范围内同名局部绑定歧义，验证变换抛出可定位的错误，无部分产物。核对点 ID、切片 ID、边界或关联位置；`require: 0` 只允许最终零命中，不吞已使用的坏边界。

## A11 局部变量捕获

- 同时检查 `ctx.args` 和 `ctx.locals`：默认参数或重新赋值之后，局部捕获得到当前参数绑定而不是传入的原实参。用内外层同名局部、解构、循环每次迭代、`catch` 和函数级 `var`，验证实际读取的绑定与值（合法未赋值的 `var` 是 `undefined`）。
- 验证 `RETURN` 的 `return ++total` 只求值一次，回调看到递增后的 `total`；独立 `INVOKE` 前的回调看到原实参求值之前的值。回调只获得浅快照，不写回目标绑定；并发或重复执行时各激活的快照不混用。
- 对 `HEAD` 读取未初始化的 `let`、同名内层 TDZ、跨 `switch` 入口绕过初始化、超出块作用域及企图捕获模块/全局名称，变换期报 `BINDING` 并列出实际命中位置和捕获名。即使 `require: 0` 也不能交付部分代码。

## A12 运行时全局变量与函数

- 在 Node 和受控浏览器分别用隔离宿主提供全局配置值及函数。构建时让这些名字不存在或不同，确认编译不取值、不调用；转换后改变全局值和函数，再执行产物，确认读写与调用使用目标当前环境，不需要注入函数注册表。核对 `globalThis.fn()` 的 receiver、裸 `fn()` 的 receiver 和缺失名称的原生行为；在浏览器另用传统脚本声明的全局 `let` 区分裸变量和 `globalThis` 属性。
- 用目标中同名参数/局部/导入排除误匹配；对未声明的裸自由名称或迁移后会被目标同名绑定截获的引用，核对 `BINDING` 及两侧位置，不静默改成对象属性。
- 分别用 `{ global: 'fn' }` 和 `{ receiver: 'globalThis', member: 'fn' }` 命中裸调用和显式全局对象调用；核对同名模块函数不被选中。配合 `Redirect` 或 `ModifyArgs` 执行输出，验证 receiver、callee getter 和实参按规则原顺序各求值一次。
