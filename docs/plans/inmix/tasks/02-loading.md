# P02 — 装饰器声明、加载集合与工厂

**需求**：R1–R4、R7–R11；**依赖**：P01。 [声明](../design/declarations.md) 限定输入、标记与类型；[加载](../design/loading.md) 定义公开接口和读取；[织入](../design/weaving.md) 定义规则信息和错误形状。

- 实现根入口类型、Stage 3 兼容签名和编译期标记。按 [声明加载流水线](../design/loading.md#声明加载流水线) 在 `transform` 的首个 JS 回调验证导入绑定与字面量，依据 [注入器](../design/injectors.md) 和 [成员](../design/members.md) 产出规则数据；可选 TS pass 后用末段回调的 Program 与新语义准备可迁移 JS 片段。保留原位置，不执行或交付声明代码。
- 导出非泛型只读 `InjectionContext`、`Return` 和 `ReturnSignal<T>`；按 [返回信号契约](../design/injectors.md#直接返回与适用位置) 在加载期验证具名导入、直接返回和所在规则。携带已确认的信号位置给 P04 织入；其它引用不当作信号，不接受旧控制选项。
- 导出附加装饰器 `Slice`、更新 `At` / `Inject` / `Inmix` 的选项类型；验证 [切片引用与重复 ID](../design/selection.md)、[捕获映射](../design/injectors.md#局部变量捕获) 及 [全局名字](../design/globals.md)，连同源坐标写入规则数据。分辨类型擦除后的值引用、全局名与 `Return`；不解析目标局部值、不读取全局对象。
- 规范化 ID、复制清单与 URL、调用显式 reader，覆盖内存、Node 本地与 Web reader；串行加载、取消、重复、IO/parse 错误按契约原子失败。用不可伪造的只读集合暴露 `targetModules`。
- `createInmixPlugin` 两种输入收敛成同一 adapter，仅在工厂阶段读取；P03 提供真正的目标织入。提供 JSDoc、建议位置和结果/诊断用法；不创建全局注册、配置文件格式或新 transform 入口。

**验收**：两种路径拿到同一输入结果；加载期间有副作用的非法声明被拒绝但不执行；远程/本地失败、无 reader、取消及错误源码不交付集合；别名可用，假同名不生效。直接做 [A03](../acceptance.md#a03-声明和加载)，成功用法并入 P04 的一个端到端测试，不再保留独立解析矩阵。
