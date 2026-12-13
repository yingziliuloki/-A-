# Cloudflare Pages 正式发布

生产入口为 https://ashare-cycle-observatory.pages.dev/ 。项目名为 ashare-cycle-observatory，生产分支为 main。Pages Functions 处理每个请求，D1 绑定名为 DB。行情和定期报告允许公开只读访问。管理后台使用专属口令，忽略请求方提供的 ChatGPT 身份头。每次登录换取七天有效的 Secure、HttpOnly、SameSite=Strict 会话。D1 仅保存会话摘要。旧的 ChatGPT Site 拥有独立的数据和登录体系。

## 浏览与管理

手机和电脑直接打开生产网址即可查看概览、股票池、年度日历、风险事件和定期报告。公开入口无需口令或登录码。自选、个人笔记、专题研究、内部任务记录和数据修改仅在管理模式下提供。管理员可以打开 /admin 或在安装本机双击 Open-Observatory.cmd，使用本机 DPAPI 保护的管理口令登录。

## 采集与恢复

行情由 Cloudflare Worker `ashare-market-collector` 获取。它每五分钟检查北京时间日程，按交易所交易日安排 08:30 隔夜公告、09:00 盘前摘要、11:40 午盘行情及 15:30 收盘行情，每天 20:00 更新公告和财报。Windows 计划任务 AShare-Pages-Collector 已停用。网站和采集均可在本机关机时运行。

Cloudflare Queues 的 `ashare-market-collection` 队列按股分发任务。D1 的 `cloud_catalog` 记录沪深名录分页，`cloud_item` 保存逐股断点、重试时间和错误。在来源异常时保留已核验数据，盘中任务错过窗口后标明状态。生产行情优先查询腾讯和东方财富，使用新浪日线补缺；公告使用巨潮和东方财富。首页「数据健康」显示最近云端调度、最近采集、应有收盘日及云端行情覆盖数。管理后台的手动刷新进入同一云端队列。

报告 Worker `ashare-cycle-report-clock` 独立运行，按北京时间交易日 17:00、周五 18:00、月末最后一个交易日 18:30 检查数据并生成相应快照。收盘数据未齐时继续等待。Cloudflare D1 的 kv 表分别用 `collector-heartbeat` 和 `clock-heartbeat` 记录采集与报告调度时间。

「即将解禁」按沪深 A 股的市场、证券类型、上市状态和板块元数据筛选。日历覆盖当日至未来 90 个自然日，默认展示 30 天内符合当前交易权限的记录。采集端在每日零点以及北京时间 08:30、09:00、11:40、15:30、20:00 的检查中同步东方财富解禁数据，后台手动刷新也会请求更新。D1 在完整读取全部分页后替换快照。

解禁池全范围的价格、PE（TTM）、PB（MRQ）、PS（TTM）和总市值从东方财富估值数据采集，行情采用最近完整交易日的收盘价，每个交易日 15:30 后检查并更新。IPO 发行价与新浪后复权因子折算为可比发行价，要求上市日因子及截至行情日的因子有效；缺少因子或带有无法解释的现金调整字段时不判断破发。破发幅度为 `(1 - 收盘价 / 可比发行价) × 100%`，PE 负值显示亏损。原始发行价的未复权对比仅在详情中单独注明。

`unlock_metric` 保存每只股票的行情日期、估值、采集时刻、检查日期及下次重试时间。队列每条消息处理三只股票；相同应有收盘日的完整记录复用，失败或过期行情半小时后重试，复权或估值缺项六小时后补查。来源故障保留原有日期，不把旧行情标成当日数据。移动端提供指标卡片，桌面端提供表格。

## 再部署

在工程根目录运行 `node pages/build.mjs` 、`node scripts/test.mjs`、`node scripts/test-pages.mjs` 、`node scripts/test-clock.mjs`、`node scripts/test-cloud-market.mjs`、`node scripts/test-unlocks.mjs` 与 `node scripts/test-unlock-metrics.mjs`。Pages 专用入口构建在 pages/out/_worker.js。迁移使用锁定的 Wrangler 4.171.0 执行 `wrangler d1 migrations apply ashare-cycle-research --remote --config pages/wrangler.json`，在新环境先运行 `wrangler queues create ashare-market-collection` 创建队列。用 `wrangler deploy --config pages/market/wrangler.json` 发布采集端，再运行 `wrangler deploy --config pages/clock/wrangler.json` 发布报告定时器，然后切换到 pages 目录执行 `wrangler pages deploy --branch main`。不能将包含 D1 数据、凭据、个人笔记的文件上传为静态资源。

验证生产环境可运行 `python pages/collector.py --verify`。它验证免登录浏览、私人数据隔离、管理员登录与退出后的只读权限。此验证脚本需在保存管理凭据的本机 Python 环境中运行。生产采集程序由 Cloudflare Workers 执行。

## 覆盖范围

Pages 版本提供浙江近三年候选、交易权限隔离、个人笔记、自选、经核查的专题池、已确认收盘与累计复权、逐项规则、财报、公告、解禁、年度窗口、规则版本、快照、CSV 和 Excel 导出。已存快照可以追溯当时观测数据。在线版尚未完成全沪深股票手动搜索、完整股权关系抽取、指数相对回测及外部通知渠道联调。两份独立工程之间不会自动同步用户笔记。
