# v6 wide chat and project tabs settlement

- Task: `v6-wide-chat-project-tabs-20261202`
- Plan: `.dev/work/v6-wide-chat-project-tabs-20261202/plan.md`
- Implementation: `.dev/work/v6-wide-chat-project-tabs-20261202/implementation.md`
- Test: `.dev/work/v6-wide-chat-project-tabs-20261202/test.md`（独立 `WideLayoutTest`，`passed`，负向控制真实失败）
- Review: `.dev/work/v6-wide-chat-project-tabs-20261202/review.md`（独立 `WideLayoutReview`，`passed`）
- Profile: `broad`（共享对话测量宽度与顶栏；全量 webapp 单测 173 通过，未跑全量浏览器套件，理由是布局改动无数据/契约变更，定向浏览器已覆盖三个视口与切换）
- Completion gate: 本次提交完成后生效。

## 稳定事实

- 对话正文最大宽：基础 840px，`≥1600px` 960px；composer 与正文同宽同左右边缘。
- 顶栏最多 3 个项目页签：当前项目第一，运行/待决定优先，剩余按最近活动补位；其他进切换器。
- 标签为“项目”，空闲最近项目也有页签；长名称省略，右侧容量/沙箱/设置不挤出。

## 验证

- 定向单测 3 passed；全量 webapp 27 文件 / 173 用例通过；typecheck、build 通过。
- 1365：正文/工具行/composer `x=304`，w=641；1568：`x=306`，w=840；1920：`x=422`，w=960；均无横向滚动。
- 1287：3 页签 + “其他 1 个项目”，无滚动；760/900/1100 顶栏也无滚动。
- `prepdex ↔ aisuangua` 页签往返，各自 URL 和原会话保持。
- 独立 `WideLayoutTest` 负向控制：把 composer 压回 720px 后对齐检查真实失败，移除后恢复。
- 独立 Review 非阻塞：`lastActivityAt:null` 回退、非法时间戳和组件级 `otherCount` 无单独用例，行为已由浏览器核对。
- 截图：`layout-1287.png`、`layout-1568.png`、`layout-1920.png`。

## 已知边界

- 顶栏最多 3 个页签是当前取舍；更多项目仍走既有切换器，不做横向滚动或无限并排。
- 窄屏移动端外壳仍是既知未完成项，不因本次改动重做。
- 未改 classic 页面、项目页/文件页宽度、Task 账本内部。
