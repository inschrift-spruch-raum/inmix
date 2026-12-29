# P05 — 调用、参数、局部值和常量注入器

**需求**：R1–R3、R9–R11；**依赖**：P03。 [注入器矩阵](../design/injectors.md) 指定每条规则形态、值传递和求值顺序；[冲突方案](../design/weaving.md) 是组合/互斥的依据。

- 实现 `Redirect`、`ModifyArg`、`ModifyArgs`、`ModifyVariable`、`ModifyConstant`。精确按 callee/局部 binding/值位置定位，拒绝一切未定义的选中形态，不把未求值的原 AST 片段当 Java 操作数。 使用 P03 的切片后候选、点 ID 诊断与全局调用选择，不在规则内重复解析。
- 对调用保证原始 receiver、getter、参数及异常顺序按矩阵保持一次；`ModifyArgs` 检查返回数组长度并保留原 receiver；`ModifyArg` 按所选实参的槽位修改。对局部赋值保留绑定、TDZ、表达式结果，对常量不改属性键、directive 或类型字面量。
- 与 P04 组合调用前观察；落实同调用独占、不同参数可叠加及祖先/后代冲突。临时例覆盖短路路径、同名函数遮蔽、不支持的 spread/optional、局部值重绑定、同节点抢占。

**验收**：为 [A06](../acceptance.md#a06-表达式注入器与求值顺序) 留记录，逐规则验证行为、求值顺序和错误；按 [A12](../acceptance.md#a12-运行时全局变量与函数) 验证全局对象 receiver 与裸调用各自保持原语义；只保留一个代表性成功用例，优先使用快捷工厂和 `ModifyArgs`/真实调用，不留其它输入矩阵。
