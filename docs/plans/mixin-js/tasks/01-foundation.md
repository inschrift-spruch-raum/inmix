# P01 — Oxc 工件、类型和包基座

**需求**：R1、R2、R4；**依赖**：无。先读 [架构与实施门槛](../design/architecture.md)，明确 wrapper 能力与本库的职责。用 [加载](../design/loading.md) 对照插件的公开形状。

- 在实施而非规划阶段，把包身份改为 `mixin-js`，锁 `oxc-transformer@0.2.5` 为 peer + dev 依赖（宿主和本库共享已核验规范；现有 pnpm 禁用自动 peer 安装）；用 pnpm 自 registry 更新 lockfile，不提交本地链接、vendor 包或实验的其他后端。保留 Node engines、ESM 单入口和现有工具链配置。删 greeting 与其测试须与真实功能同变更，不能先留下空发布包。
- 用 0.2.5 的公开导出做两个真实探针。按 [声明加载流水线](../design/loading.md#声明加载流水线) 先取 AST/语义并剥离装饰器，再对 TS 擦除类型，最后在另一 JS 插件读新语义；分别验证普通值导入、`Return` 别名和类型导入在擦除后的关联。目标探针把片段合入 JS 并串联观测插件/适用的官方 pass；合成真实 `#private` 引用、标识符和导入，验证 AST 生成与 UTF-16（含非 ASCII）诊断。核对注释和单源 map，不把 Mixin span 贴到目标文本上。 同一探针核对语义快照能区分块内同名绑定、类型引用和未解析值名，并验证剥离 `@Slice` / `At` 后仍保有所需原位置；快照不代替确定初始化分析。
- 真实验证回调抛错导致 promise 拒绝且保留 cause、后续 pass 不再执行；对照仅返回 diagnostics 仍 codegen 的上游行为。Node 检查外部 peer 解析；用真实 Chromium 与临时宿主确认上游 WASM loader、worker 和 isolation 条件。P07 负责本库成品的完整消费，不用探针取代。
- 确定 shared declarations/编辑接口的最小骨架和发布入口，不提前实现规则或把内部 Oxc 适配细节公开。

**验收**：记录所用 registry 版本、运行环境、探针输入与结果；[A02](../acceptance.md#a02-指定依赖与失败边界) 和 A09 的依赖/环境前置条件可复现。未通过的项给出最小复现和明确影响，优先在公开 AST/插件接口内调整表达；不得冒充成功。探针不长期保留为测试。
