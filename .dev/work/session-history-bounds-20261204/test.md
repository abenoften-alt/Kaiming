# 测试：会话历史读取与工作集上界

## 开发自查

### 服务端

- `test/history-cache.test.ts`（8）
  - 相同文件第二次读取返回同一缓存对象；追加、截断后失效并读到新内容；
  - 不同 `agentDir` 不共用缓存对象；
  - 大文件尾部读与完整读取的最后 5 条 id/inputId/leaf 一致；
  - marker 在首个尾部块之前时仍返回正确 inputId；
  - 恰好 `limit` 条消息时 `hasEarlier=false`，包括 100 条全在一个尾部窗口内的真实负向控制；
  - 尾部含畸形行时 fallback 完整读取并保留 `problems`。
- `test/server-stream.test.ts`（15，含新增 1）
  - 1.3MB idle 历史经 `session.stream.prepare` 返回最后 100 条、正确 inputId、hasEarlier、leaf 和空 problems；
  - 既有 live snapshot、fallback、分页与流测试通过。

### 前端

- `webapp/test/slot.test.ts`（36，含新增 4）
  - 1000 条上限下 live 消息保留最新尾部并淘汰最旧；
  - 满时 older 不再 prepend；
  - 部分 older 页面按剩余空间保留靠近当前视口的部分；
  - 空 older 页隐藏“加载更早”。
- `webapp/test/v6-slot-bound.test.ts`（1）
  - 1001 个 `message_start` 后 items 与 liveKeys 都保持 1000，最旧 live key 被移除。

## 定向结果

- `npx vitest run test/history-cache.test.ts test/server-stream.test.ts` → **23/23**
- `npm --prefix webapp run test -- test/slot.test.ts test/v6-slot-bound.test.ts` → **37/37**
- 全量服务端 `npm test` → **78 文件 / 817 用例**
- 全量 Webapp `npm --prefix webapp test` → **31 文件 / 195 用例**
- `npm --prefix webapp run typecheck` 通过。
- `npm --prefix kaiming run typecheck` 仍有 12 个既有 Web UI/i18n 测试诊断，均在未改文件；`history.ts`、`stream-methods.ts` 和前端状态文件无新诊断。

## 负向控制

- 追加历史后缓存必须失效；返回旧 records 会使测试失败。
- 尾部没有 marker 覆盖时不能静默返回 `inputId:null`；测试要求从完整读取得到 `i-all`。
- 工作集达到上限后仍 prepend 会使长度超过 1000，测试会失败。

## 未覆盖

- 真实浏览器 E2E 未在本轮执行；工作集行为由 reducer 单元测试覆盖，页面按钮依赖 `hasEarlier` 状态。
- 磁盘保留、`session.cleanup` 与 Pi JSONL 的关系未改，未执行删除测试。
