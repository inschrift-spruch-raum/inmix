# 内部接口和必须保留的行为

这是行为保留清单，不重写原规范。详细选择、绑定和时序仍以[原设计](../../mixin-js/design/README.md)与[原验收 A01–A12](../../mixin-js/acceptance.md)为准。下列函数名用于对照现有实现，新的内部签名可按调用需要收窄。

## 公开接口与 Oxc 装配

- 根入口保持已有的全部值和类型。`loadMixins(sources, options?)` 异步；`createMixinPlugin(loaded)` **同步**返回原生 `{kind: "js", name, run}` 插件，清单重载才异步。装饰器、`At` 和 `Return` 仍是不可在运行时直接使用的静态标记；不新增默认导出、子路径或 `mixin-js` 运行时依赖。
- `LoadedMixins` 的 brand、冻结 `targetModules`、实际声明数据的 WeakMap 和工厂识别在 `plugin.ts` 共用同一份；内存仅跨成功集合／变换复用已准备声明。不能用结构相同的对象伪造；变换不得写回集合、缓存目标 AST 或重用另一次变换的合成名称。
- `plugin` 保持 `copySources` 验证、URL 拷贝、显式 reader、AbortSignal 和清单读取顺序。只有完整读取、验证和准备后才冻结集合；目标模块 ID 的顺序及同优先级稳定排序不变。目标由调用者提供，插件不读目标文件；不增加 Node 内建依赖、隐式 FS 或 fetch。
- 声明 Oxc pass 顺序：`collectModule` 借原 Program 和语义校验、移除 DSL 装饰器，返回 Program；TS 源仅在此处衔接官方 TS pass；`captureModule` 用新语义定位原类和处理函数并提取可迁移结果。使用同一次流程的准备数据，不执行声明、重新猜 owner、拼接源码或用解析器替换 peer。

## 选择与编辑

1. 插件按 `input.filename` 精确查模块，未列入时返回空编辑；已列入时使用原语义，在目标 Program 的克隆上建唯一索引。候选只看原运行时节点，函数/类/成员名称、作用域、类型位置、真实私有名和全局形态不变。
2. `selectPoints` 按 selector 枚举候选后解析原范围，先验证切片的唯一/有序、包含两端，再计算范围内 ordinal 和整规则 `require/expect`。保留注入点 ID 对选择器的关系。`require: 0` 不掩盖无效的使用中切片、同点重复或绑定错误。分配的临时名、补入的成员或新语句都不进入本轮搜索。
3. `makeFreshNames` 在生成任何名称前保留原目标及准备过的处理函数所用的名称。`migrateHandler` 克隆 handler，依靠原引用身份保留 ESM 导入和 shorthand、当前作用域、Shadow/Unique，区分全局裸名称与 `globalThis` 的对象调用；不能将后者作为替代来规避遮蔽。名称分配、导入去重/重基顺序与现状一致。
4. 回调和表达式只向计划登记。`Inject` 保留 `HEAD` / `RETURN` / `TAIL` / 调用前的时机、入口实参和现场局部浅快照；返回表达式先求值一次。仅消费该次 handler 实际交回的私有身份信号：普通返回不读属性，`finally` 丢弃的信号不覆盖先前有效返回，目标自己的 `finally` 有原优先级。保留同步/异步、构造器 `super()`、不支持形态以及 readonly 语义。
5. 表达式与成员继续共享一个计划。验证 receiver、getter、实参、短路、`await` 与原函数调用次数；保留真 `#` 私有名、外壳修饰及原 directive。重叠编辑、桥接同名、Overwrite 与注入等在应用前报错；规则优先级不豁免冲突。
6. 所有规则通过后才 `applyPlan`：**表达式替换 → 函数回调插入/包裹 → 覆盖体 → 新成员 → 导入**。该顺序使回调与参数改写可组合，尤其 RETURN 保存的是已按计划改写且仅求值一次的表达式。合成节点按现行做法标记；保留原目标节点及范围。交还 Program 给 Oxc 更新语义并生成代码；后续插件继续看见真实变换结果。

## 失败与位置

- 同一 `MixinError` 类型用于加载和织入。保留 `issues` 的阶段、分类、集合顺序、源/目标和关联位置、点/切片 ID、原始 `cause` 及 Oxc 包装边界。Oxc 自己的目标语法问题仍在原生 `errors`；Mixin 失败不把错误降为 warning，不提供部分结果、不让后续 pass 运行。一次失败不污染原 Program、加载集合、其它文件或之后的调用。
- Sourcemap 用原始目标而非 Mixin 源作映射；保留 Oxc 支持的原注释与非 Mixin 装饰器，不伪造合成内容来源。相同输入和 Oxc 版本对照实际生成代码/诊断/源映射，不把库 bundle 字节、内部栈行号或声明文件排版当作兼容接口。
