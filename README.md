# 股票模拟交易台（独立部署就绪项目）

本项目为独立运行、独立构建、部署就绪的双模式**股票模拟交易台**网页游戏，与 **Jiuhuweisi Lab / Bilibili Toy** 主站解耦。

- GitHub 公开仓库：https://github.com/jiuhuweisi-maker/stock-sim-game
- 开源协议：[MIT License](./LICENSE)

> **合规声明**：纯股票现金账户游戏，严禁货币对、外汇、杠杆、保证金、贷款、透支、做空、真实交易与真钱下单。
> - **历史走势回放**：价格数据来自用户导入 CSV 或已授权兼容端点；买卖与盈亏为模拟；不叠加任何虚构历史新闻。
> - **无限模拟**：价格与事件均为虚构模拟数据，不代表真实行情或真实公告，不构成投资建议。

---

## 本地运行、测试与构建

```bash
npm install
npm run dev        # 开发服务器：http://localhost:5174
npm run lint       # ESLint 代码检查
npm run typecheck  # TypeScript 类型检查
npm test           # Vitest 单元测试（含 fake-indexeddb）
npm run build      # 生产构建（输出至 dist/）
npm run preview    # 预览构建产物：http://localhost:4174
```

> Windows PowerShell 若限制 `npm.ps1`，请改用 `npm.cmd`。

---

## 现有数据源只读核查结论与真实阻塞点

开始前仅对 Jiuhuweisi Lab 主站执行了**只读检查**，未改动任何主站文件：
1. **已有服务**：主站存在 `server/stockProxyPlugin.ts` 与 Cloudflare Function `functions/api/stocks/[[path]].ts`，暴露 `/api/stocks/search?q=` 与 `/api/stocks/history/:id?adjusted=`，上游代理自**东方财富**、**腾讯财经**和 **Yahoo Finance** 非官方接口。
2. **已有静态样本**：`public/data/stocks/` 内含 5 只样本（`1.600519`、`116.00700`、`0.300750`、`105.AAPL`、`105.NVDA`），其中腾讯前复权对高分红标的早期存在**负价格**（如 `1.600519` 于 `2011-03-01` 收盘 `-207.07`）。
3. **独立应用的真实阻塞点与许可边界**：
   - 上述第三方非官方接口无明确的商业/独立再分发许可，且浏览器直连存在 CORS 限制。
   - 本项目**不复制**主站数据、**不硬编码**未授权接口、**不绕过限制抓取**，默认处于未连接外部 API 状态，并以 **CSV 导入作为立即可用的真实历史数据后备**。
   - `CompatibleApiStockProvider`（`src/data/compatibleApiProvider.ts`）已完整实现 `/api/stocks/*` 契约，并会自动剔除 `<= 0` 的早期前复权负价记录并给出明确提示；若未来取得合法授权且开放 CORS 的服务端点，可在界面「数据源 / CSV → 兼容 API 配置」直接填入接入。

---

## `StockDataProvider` 接口契约（待接入规范）

见 `src/data/provider.ts`：
- `search(query: string, signal?: AbortSignal) => Promise<StockSearchResult>`：返回匹配项（`id`, `code`, `name`, `exchange`, `currency`, `sourceLabel`, `adjustmentAvailable?`）及重名/多市场冲突标记 `hasConflict`。
- `loadHistory(stockId: string, options?: { adjusted?: boolean; signal?: AbortSignal }) => Promise<HistoricalStockSeries>`：返回完整可用日线 `bars: DailyBar[]`、起止日期、交易日数、复权说明（仅数据源明确提供时）与警告列表。

---

## CSV 导入格式说明

必需列：`date`（或`日期`）、`open`（或`开盘`）、`high`（或`最高`）、`low`（或`最低`）、`close`（或`收盘`）；可选列：`volume`（或`成交量`）。支持 UTF-8 / BOM 与逗号/分号/制表符分隔。

```csv
date,open,high,low,close,volume
2025-01-02,100.00,103.50,99.20,102.40,1520000
2025-01-03,102.40,104.10,101.00,101.80,1280000
```

系统会自动校验：
- 日期格式（`YYYY-MM-DD` / `YYYY/MM/DD`），重复日期拒绝导入，乱序日期自动升序排序并提示；
- `low ≤ min(open, close) ≤ max(open, close) ≤ high`，剔除 `≤ 0` 的非正价格记录并提示；
- 超过 10 个自然日的间隔提示（不补造缺失日线）；
- 未提供成交量时隐藏成交量副图，不伪造量能。

---

## 核心玩法与工程边界

- **历史走势回放**：仅展示已揭晓行情（周/月 K 随日 K 渐进聚合，绝不泄露未来）；拖动回放滑杆只改变查看位置，不影响持仓与下单；支持从过去位置创建**独立分支**（需明确确认，不覆盖原局）；完全不生成虚构新闻。
- **无限模拟**：无固定天数上限、无固定价格上限；可复现状态 PRNG（Mulberry32）按需逐日生成；IndexedDB（`jiuhuweisi_stock_sim_v2`）按 100 根日 K 分段增量保存，写入失败时明确弹出警告提示；事件卡在揭晓前自动停播并等待玩家决策，揭晓后保持暂停。
- **纯现金整股交易与手续费**：默认初始资金 `100,000`（单局单币种，跨币种切换需确认开新局）；固定游戏规则手续费 `0.05%`、最低 `1` 单位（明确标注不代表交易所真实费率）；限价单预留现金/锁定股数，后续 K 线触价全额成交，支持取消。

---

## 静态部署与未来嵌入方式

1. **独立静态部署**：运行 `npm run build`，将 `dist/` 部署至任意静态托管（已设置 `base: './'`）。
2. **React 挂载嵌入**：从 `src/embed/index.ts` 导入 `StockSimGame` 与 `src/styles/game.css`（所有自定义样式严格限定在 `.ssg-*` / `--ssg-*` 命名空间），传入 `onExit` 回调即可。
3. **隔离 iframe 嵌入**：加载 `?embed=1&mode=infinite&seed=INF-2026&parentOrigin=https://jiuhuweisi.me`，内置严格 `origin` 白名单校验与最小化 `postMessage` 协议（`channel: "jiuhuweisi:stock-sim-game:v1"`）。
4. **主站作品页挂载 GitHub 仓库链接**：待主站搭建好该游戏窗口后，只需在主站 `projects.ts` 对应条目填入 `repoUrl`，`PlayPage.tsx` 会自动按网站统一风格在右上角展示「GitHub 仓库」按钮：

```ts
repoUrl: 'https://github.com/jiuhuweisi-maker/stock-sim-game',
```

---

## 参考思路与许可证核查说明
- 仅借鉴交互与架构思路，未复制外部仓库源代码：TradeGame（短局节奏）、Stockade（模块分层，已彻底排除外汇/加密货币/期货）、Beta-Stock（纯现金订单校验边界）。
- 当前仅使用 `react`、`react-dom`、`lucide-react`、`motion` 等标准 MIT/ISC 开源依赖，未引入整套重型 UI 动效库。
