# v6 wide chat and project tabs implementation

- Task: `v6-wide-chat-project-tabs-20261202`
- Profile: `broad`

## 改动

### 对话宽度

`src/v6/styles.css`：

- 基础 `.transcript-inner` 最大宽 936px（左右 48px 后正文 840px），`.composer-inner` 840px；`≥1600px` 分别 1056px / 960px。
- `.msg-body` 去掉自身 720px 上限，宽度由转录内容列决定；成员抽屉仍由 `.member-body .transcript-inner` 的既有 override 限制。
- 结果：1365/1568/1920 下段落正文、工具行和 composer 的左右边缘一致；1920 正文 960px。

### 顶栏项目页签

`src/v6/shell/TopBar.tsx`：

- 新增 `pickProjectTabs`：当前项目固定第一，其次运行中/待决定项目，剩余槽位按 `lastActivityAt`（回退 `updatedAt`）补最近使用项目，最多 3 个；其余走“其他 N 个项目”。
- 标签从“运行中”改为“项目”，因为页签现在会包含最近使用的空闲项目；每项保留状态字形、`N 在跑`/`等你` 和路径 title。
- `.project-tab` 最大 180px，名称省略，避免挤压右侧容量、沙箱和设置。
- 新增 `test/v6-project-tabs.test.ts` 覆盖排序、补位、去重和上限。

## 验证

- `npm test -- v6-project-tabs.test.ts`：3 passed；typecheck、build 通过。
- 1287：三段正文/工具行/composer x=304、w=563；顶栏 3 页签 + “其他 1 个项目”，无横向滚动。
- 1568（账本可见）：正文 `x=306 w=840`，composer `x=306 w=840`；正文和 composer 完全对齐。
- 1920：正文/composer `x=422 w=960`；账本 x=1556，无横向滚动。
- 760/900/1100 顶栏仍无横向滚动；当前项目随切换移到首位。
- 点击 `prepdex → aisuangua` 往返，URL 与各项目原会话保持（`思考 · 261 字` 原会话）。
- 截图：`layout-1287.png`、`layout-1568.png`、`layout-1920.png`。
