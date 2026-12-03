# 独立测试：会话历史读取与工作集上界

由独立 Test Session 执行，只读；未修改生产代码或测试。临时探测脚本位于 `/tmp` 并已删除。

## 定向

- `npx vitest run test/history-cache.test.ts test/server-stream.test.ts test/server-read.test.ts` → **3 文件 / 49 用例通过**。
- `npm --prefix webapp run test -- test/slot.test.ts` → **36/36**。

## 独立负向/边界检查

`node --experimental-strip-types /tmp/history-bounds-check.mjs` → **29/29**：

- 653KB 历史尾部 100 条与全量读取逐字段一致，`inputId` 无 null，`leaf` 正确；
- 追加后缓存失效，tail 窗口滑动到新尾部；
- 尾部畸形行回退完整读取，problems 与全量一致；
- 9.2MB 文件 marker 在 8MB 扫描窗口外，仍回退完整读取并保持 `inputId`。

`vite-node /tmp/slot-bounds-check.ts` → **44/44**：

- 两套 shell 的 `MAX_TRANSCRIPT_MESSAGES === 1000`；
- snapshot 1500 条保留最新 1000；live 超出淘汰最旧；older 部分页保留靠近当前视口部分；
- 空 older 页和满页后 older 都设置 `hasEarlier=false`，items 不再增长。

## 类型

`npm --prefix webapp run typecheck` 通过。

## 未覆盖

- 未在本轮重新运行全量套件（由开发者全量结果和本定向独立检查组成）。
- `loadEarlier` 的 React hook 运行时未单独驱动；两端上限守卫由静态检查与 reducer 测试覆盖。
- `currentHistory` live 路径由现有 server-stream 测试覆盖，未另造独立探测。
