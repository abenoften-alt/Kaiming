# 上下文效率讨论记录

日期：2026-12-03
基线：`v0.06`，当前 `main` 在第 1 层分发上下文优化之前。

## 已确认判断

- 主管慢和 token 高，主要来自每步重复 `task(op=get)`、读取报告全文，以及 `update → dispatch` 的串行模型回合。
- 推荐先做第 1 层，再做第 2 层；第 3 层绿灯自动接力暂不做。
- 第 1 层：`dispatch`/`step-wake` 返回结果摘要卡（summary、verdict、checks 统计、失败项、bodyPath、scopeCheckText）；`task(op=get)` 提供 summary/full 模式和按 `resultIds` 读取；`chief.md` 要求绿灯不读全文、指令只写增量关注点。
- 第 2 层：`task(op=dispatch)` 原子接受 `phase + summary + sessions`，先校验和创建成员，避免两次主管往返；成员已启动后的 timeout/blocked 不回滚。
- 第 3 层：宿主绿灯自动接力，暂不启动；它会丢掉主管对边界假设和回归点的轻量把关，属于产品交付契约变更。

## 长上下文与缓存

- 第 1 层不会追溯删除已进入主管会话的历史 `get` 结果；在 100k+ 上下文下主要是边际改善。
- 单轮节省约为 `(full get + read) - 摘要卡`，相对当前上下文可能只有几个百分点；真正收益之一是少 4～8 次模型回合。
- 缓存按前缀工作：工具返回内容变化不破坏旧前缀；工具 schema 和 system prompt 变化会导致部署后一次冷启动，之后重新缓存。
- 决策仍在原主管会话；不新开决策会话。新会话会丢失 Task 上下文并需要重新 `get`。

## 文章灵感（Claude Code code review）

值得吸收：

1. Review 发现分 `blocking / nit / pre-existing`；pre-existing 只记录，不阻塞本轮。
2. 本地 Merge Queue：临时合流 Worktree 合并 main + task branch，组合树重新 Review/Test，通过后 ff-only 回 main；失败丢弃临时树。
3. 确定性门禁前置：typecheck/build/对应单测缺失或失败时，主管直接退回 developer，不派 Reviewer。
4. 按改动路径命中 REVIEW.md / Settlement lessons，等教训规模变大后再做。
5. Review 收敛软上限：连续两轮未收敛就重新评估方案或请问用户；复审只看新增 diff 和原问题关闭情况。

不照搬：多 Agent 投票、独立 Security 角色/审批分级、Feature Flag/金丝雀、绿灯全自动接力。

## 下一步

先落地第 1 层并测量主管回合数、`get`/`read` 次数、cache read/write 和交接延迟；再决定第 2 层。当前先处理独立 Review 无法读取 Task worktree 的严重缺陷。
