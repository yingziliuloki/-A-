# A 股周期观察台

面向手机和电脑的 A 股筛选、限售股解禁与周期持仓观察平台。

**在线访问：[ashare-cycle-observatory.pages.dev](https://ashare-cycle-observatory.pages.dev/)**

公开页面无需登录。自选、个人笔记、专题研究与修改操作需要管理员登录。

## 功能

- 浙江近三年上市股票的规则筛选、财务与公告核查。
- 沪深 A 股未来 7、30、60、90 天的解禁日历，区分当前交易权限与权限外观察。
- 解禁股票的收盘价、IPO 发行价、可比发行价、破发幅度、PE（TTM）、PB（MRQ）、PS（TTM）和总市值。
- 年度观察窗口、定期报告和历史快照。
- Cloudflare 云端定时采集、失败重试和持久化存储，本机关机后仍可运行。

破发判断使用复权后的可比发行价。数据缺失显示“待核实”，PE 负值标注亏损。行情以最近完整交易日收盘为准，页面显示实际行情日期。

## 项目结构

| 路径 | 用途 |
| --- | --- |
| `src/` | 数据接口、筛选规则与服务端逻辑 |
| `ui/` | 网页及移动端布局 |
| `pages/` | Cloudflare Pages 入口、部署配置及运维脚本 |
| `pages/market/` | 云端行情采集 Worker 与 Queue 消费者 |
| `pages/clock/` | 定期报告 Worker |
| `drizzle/` | D1 数据库迁移 |
| `scripts/` | 构建与验证脚本 |

## 构建与验证

使用 Node.js 24。在项目根目录运行：

```sh
node pages/build.mjs
node scripts/validate-artifact.mjs
node scripts/test.mjs
node scripts/test-pages.mjs
node scripts/test-clock.mjs
node scripts/test-cloud-market.mjs
node scripts/test-unlocks.mjs
node scripts/test-unlock-metrics.mjs
```

Pages 构建结果位于 `pages/out/`，不提交到 Git。

## 部署与数据更新

生产网站使用 Cloudflare Pages、D1、Workers Cron 和 Queues。行情采集程序每五分钟检查任务，收盘行情与解禁股票估值在交易日北京时间 15:30 后开始更新；解禁日历在每日多个时点同步。来源异常时保留带有原日期的已核实数据并重试。

部署命令、定时计划与管理入口见 [Cloudflare Pages 部署说明](pages/DEPLOYMENT.md)。仓库中的 Cloudflare 项目名与数据库绑定对应现有生产站点，部署到其他账号时需替换。管理凭据通过 Cloudflare Secrets 和本机受保护存储配置，不包含在仓库中。

`OPERATIONS.md`、`.openai/` 及部分本机脚本保留早期 ChatGPT Sites 部署流程；当前生产环境以 `pages/DEPLOYMENT.md` 为准。
