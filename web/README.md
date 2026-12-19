# AI 智能客户记账（网页版源码）

这是 Muse TypeScript space 网页版源码快照，导出自 Muse 中的
「AI 智能客户记账」应用（slug：`ai-zhi-neng-ke-hu-ji-zhang`），供提交到
GitHub 私有仓库 `sunlightFox/ai-client-bookkeeping-android` 的 `web`
分支 `web/` 子目录。

## 内容

- `client/` — React 客户端源码（`client/src` 全部文件、`index.html`、
  `build.mjs`、`tsconfig.json`）
- `server/` — 服务端 actions 与数据库 schema（`server/src/actions.ts`、
  `server/src/schema.ts`、`server/tsconfig.json`）
- `drizzle/` — 数据库迁移 SQL（`0001`–`0011`）与 `meta/_journal.json`
- `package.json`、`bunfig.toml`、`tsconfig.base.json`、`space.json` —
  项目与 Muse space 配置

## 构建说明

`package.json` 含本机 `file:` 绝对路径依赖（例如
`@hatch/space-sdk` 与 `lucide-react` 指向本机文件），克隆后需在
Muse 运行时中打开，或替换为可公开获取的依赖后才能构建；直接在
普通环境中执行安装/构建会因这些本机路径不存在而失败。

## 未纳入本次提交

- `bun.lock` 与 `icon.webp` 不纳入本次文本源码提交。
- 数据库与用户数据（`app.db` 等）、`node_modules`、构建产物、
  审计与运行缓存、内部说明文件（`DATA-PLAN.md`、`AGENTS.md`）均未导出。
- 本快照不包含任何客户、账单、消息、产品、设置数据或密钥。
