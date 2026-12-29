# 加载与插件接口

## 公开用法

以下为计划中的 TypeScript 形状；只发布根入口，`TransformPlugin` 来自 `oxc-transformer`。

```ts
type InmixSource =
  | { readonly id: string; readonly code: string }
  | { readonly id: string; readonly url: URL }
type SourceReader = (url: URL, signal?: AbortSignal) => Promise<string>
type LoadOptions = { readonly read?: SourceReader; readonly signal?: AbortSignal }
// LoadedInmixes 是不透明、不可变的；唯一公开数据是只读 targetModules。
function loadInmixes(sources: readonly InmixSource[], options?: LoadOptions): Promise<LoadedInmixes>
function createInmixPlugin(loaded: LoadedInmixes): TransformPlugin
function createInmixPlugin(input: LoadOptions & { readonly sources: readonly InmixSource[] }): Promise<TransformPlugin>
```

显式加载适合批量目标复用和分开诊断：

```ts
import { readFile } from 'node:fs/promises'
import { loadInmixes, createInmixPlugin } from 'inmix'
import { transform } from 'oxc-transformer'

const sources = [{ id: 'rules/counter.inmix.ts', url: new URL('./rules/counter.inmix.ts', import.meta.url) }]
const read = (url: URL, signal?: AbortSignal) => readFile(url, { encoding: 'utf8', ...(signal && { signal }) })
const loaded = await loadInmixes(sources, { read })
const plugin = createInmixPlugin(loaded)
// 快捷用法：const plugin = await createInmixPlugin({ sources, read })
const result = await transform('game/counter.js', targetText, { sourceType: 'module', plugins: [plugin] })
if (result.errors.some(error => error.severity === 'Error')) throw new Error('目标变换失败')
// 调用方处理 result.code / result.map，不执行 result。
```

示例中的 `targetText` 由构建系统提供。快捷工厂在返回插件前等价调用 `loadInmixes`；不是收到第一个目标后才延迟读取。Inmixes 与插件两者都不持有目标文件 IO 或运行时类对象。

## 来源、读取规则和生命周期

- `id` 与目标 `module` 是同一逻辑根下的 POSIX 相对模块 ID，带 `.js`、`.mjs`、`.ts` 或 `.mts` 扩展；不接受根路径、盘符、反斜杠、空/`.`/`..` 段和 URL query/hash。大小写精确。`id` 决定源码语言、诊断名和迁移导入的相对基址；`url` 只决定读取位置，可能不同。由宿主把原始路径映成合规 ID，并把该 ID 作为 `transform` 的 filename。
- 每个条目必须恰有 `code` 或 `url`，列表可为空（得到无规则集合）；拒绝重复 ID 和无声明的源码条目。规范化期间复制清单和 URL 值，避免调用者在 await 后改变注册输入。每个 URL 条目需显式 `read`；不暗中读磁盘、发请求、发现配置、执行模块或回退到 `eval`。提供和文档化内存、Node `file:` 和浏览器 `http(s):` 的完整用法。
- 读取 adapter 是宿主权限接缝。Node 示例只对授权 `file:` 读取，不允许任意远程 URL；Web 示例检查 `response.ok`、传入 `signal`、省略 credentials、拒绝重定向，受浏览器 CORS 与跨源隔离策略分别约束。库不承诺运行不受信任处理函数的沙箱，也不从 Inmix 声明参数调用外部函数。
- 先验证清单，再按数组顺序读取、解析、归一化。失败抛 [诊断](weaving.md#诊断)，不返回部分可用集合。加载开始、每次 await 前后检查 `signal`，向 reader 传递；如果 reader 不理会取消，它返回后停止且没有可用集合，不宣称能强行终止 host IO。默认无重试、缓存、隐式 watch；更新源码后重建集合与插件。
- `LoadedInmixes` 内部保存规则、来源及已准备的 AST，公开只读去重的 `targetModules`（首次出现顺序），不是凭相同字段可伪造的对象。集合可被多个插件和并发变换复用，不跨 `run` 累积匹配或写入引用。所有需写的 AST 片段在应用时独立复制。

## 声明加载流水线

`loadInmixes` 对每份已读取的源码调用一次 `oxc-transformer` 0.2.5 的 `transform(id, code, { sourceType: 'module', plugins })`，由 `id` 推断 JS/TS 语法。所有分析在本次调用的 JS 插件内完成，不调用已移除的独立 `parse`、`analyze` 或 `generate`。

1. **提取**：第一个 JS 回调从原始 `program` 和 `semantic` 验证 DSL 的具名导入绑定、选项、声明形态及 [`Return` 的直接返回用法](injectors.md#直接返回与适用位置)。归一化 [点 ID 和切片引用](selection.md)、局部捕获名及 [`globals` 名单](globals.md)，只存静态元数据和源坐标。剥离装饰器时保留处理函数和 `Return` 值导入，供后续分析。
2. **擦除**：只对 TS 来源安排 `oxc_transform_typescript()`，处理可擦除类型；不运行装饰器 lowering，不执行任何 Inmix 定义。JS 来源直接进入下一阶段。
3. **捕获**：最后一个 JS 回调读取当前 Program 及新 `semantic`，用声明身份定位去类型的处理函数、作用域和信号位置；区分信号标记、普通值导入和允许的运行时全局。不会在此处解析目标局部或读取运行时值，也不复用旧快照 ID。待 `transform` 成功且无 `Error` 诊断后提交；解析失败、语义或插件报错、插件抛错、codegen 失败或缺失捕获结果时报告加载错误并附可用的源位置，不返回部分集合。

成功时 Oxc 仍会为这个内部调用生成 `result.code`。加载器只使用规则、AST 和诊断，不交付或执行该字符串，不用重新解析生成的源码来取得语义。随后宿主对目标源码发起独立的 Oxc `transform`；这不增加 `inmix` 的公共变换入口。

## 插件执行和产物边界

- 插件实现已发布的 `kind: 'js'`、`name`、`run(input)` 接缝；pipeline 中放在能改目标形状的插件与 TS/装饰器/语法 lowering 之前。对未列在 `targetModules` 的文件返回不替换 Program 的成功结果；命中模块才选目标、匹配、规划、织入。只把原始源码送进插件一次；已织入的代码不作为续跑输入，也不承诺幂等。原始输入反复或并发编译必须给确定结果。
- Oxc 一次只有一个 filename，插件不知道调用方遗漏了哪个文件。整批消费应以 `loaded.targetModules` 对照构建输入及成功结果；快捷模式适用于已有完整目标清单的宿主，不能用‘某个文件没报错’冒充整批完成。宿主发布前统一通过 [整体验收](../acceptance.md) 的对照，不需要本库维护全局 finish 阶段。
- 规则失败在 [织入模块](weaving.md) 抛 `InmixError`，使 Oxc promise 拒绝，不会继续 codegen；调用者可沿 `cause` 找到诊断。Oxc 的解析和其他插件诊断仍按原接口，调用方必须检查 `errors`。返回值仍是上游 `code` / 可选 `map` / `program` / `sourceType` / `comments` / `errors`；结果的 `sourceType` 是完整模式（例如 `js/module`），不同于输入选项 `sourceType: 'module'`。本库不包装或后处理，也不导出自己的 `transform`。
