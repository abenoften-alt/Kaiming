# 结算：会话历史读取与工作集上界

## 交付结果

- idle `session.stream.prepare` 只读 JSONL 尾部，无法证明 input 关联或边界时回退完整读取；
- `readPiHistory` 按文件身份缓存，追加/截断/替换/attachment 目录变化失效；
- 两套聊天 shell 的工作集最多 1000 条，live 保留最新尾部，满后停止加载更早；
- 不删除、截断或迁移 Pi 历史；`session.cleanup` 的磁盘语义未改。

## 验证

- 开发定向：history+stream **23/23**，slot+v6 **37/37**。
- 全量：Kaiming **78 文件 / 817 用例**，Webapp **31 文件 / 195 用例**。
- 独立 Test：定向 **49/49**，独立边界探测 **29/29 + 44/44**，webapp typecheck 通过。
- 独立 Review：**PASS**，F1/F2/F4 已关闭，F3 为文档化尾部边界；详见 `review.md`。
- 已知既有诊断：`npm --prefix kaiming run typecheck` 的 12 个 Web UI/i18n 测试诊断（未改相关文件）。

## 文档

- `docs/technicalnew/runtime-contract.md`：历史缓存与 idle 尾部读取；
- `docs/technicalnew/ui-design.md`：1000 条工作集上界；
- `docs/technicalnew/validation.md`：本次证据与边界。

## 剩余事项

- 磁盘保留/归档/`session.cleanup` 与 Pi JSONL 的关系仍是后续独立工作，删除用户历史需要单独决策。
- idle 尾部读取只报告扫描尾部的 problems；完整 `session.messages.list` 仍报告全文件 problems。遇到尾部畸形会回退完整读取。
- 真实浏览器 `loadEarlier` 按钮未在本轮驱动；reducer 与页面条件已有测试/静态核对。
