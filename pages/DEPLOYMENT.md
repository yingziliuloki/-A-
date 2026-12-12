# Cloudflare Pages 正式发布

生产入口为 https://ashare-cycle-observatory.pages.dev/ 。项目名为 ashare-cycle-observatory，生产分支为 main。Pages Functions 处理每个请求，D1 绑定名为 DB。本站使用专属口令，忽略请求方提供的 ChatGPT 身份头。每次登录换取七天有效的 Secure、HttpOnly、SameSite=Strict 会话。D1 仅保存会话摘要。旧的 ChatGPT Site 拥有独立的数据和登录体系。

## 登录

在安装本机双击 Open-Observatory.cmd，把已复制的访问口令粘贴到登录框。密码保存在创建部署的 Windows 用户配置下，采用 DPAPI 保护。手机打开相同网址。在已登录的电脑网页左下角点「手机登录码」，用手机相机扫窗口内的网址二维码，再将四组字符输入手机登录框。登录码 10 分钟内有效，只能使用一次。手机打开「栏目菜单」可进入核心股票池、自选、风险和历史报告，或退出登录。不要发送口令至公开聊天或提交到源码仓库。

## 采集与恢复

已注册 Windows 计划任务 AShare-Pages-Collector。当前用户登录后，任务按分钟检查北京时间日程。本机采集日程包含交易日的 08:30、09:00、11:40、15:30 以及每天 20:00。Cloudflare Worker ashare-cycle-report-clock 每五分钟检查一次数据库，按北京时间交易日 17:00、周五 18:00、月末最后一个交易日 18:30 生成日报、周报和月报，并处理年度周期提醒。收盘数据未齐时报告等待补齐。可在 D1 的 kv 表以 clock-heartbeat 核对云端最近执行时间。浏览器可以关闭。本机断网或关机时，Pages 继续提供最后成功保存的快照；更新依赖本机上线。盘中时点错过后不会补造当时的行情。日期、规则版本和任务状态可在网页核对。系统设置的手动刷新进入同一队列。

工作状态、逐股断点与上游错误保存在 %LOCALAPPDATA%/AShareSite/pages-private/。失败任务五分钟后重试，调度器以 Windows 命名互斥体避免重复执行。原始工作缓存保留两天，历史研究报告保存在 D1。集齐当前交易日收盘前，收盘任务保持待重试。腾讯和东方财富异常时，使用 BaoStock 不复权日线、累计因子及新浪财经复权资料。部分公告查询存在条数限制，用户需核对公司原文。标题命中只作为风险线索。

## 再部署

在工程根目录运行 `node pages/build.mjs` 、`node scripts/test.mjs`、`node scripts/test-pages.mjs` 与 `node scripts/test-clock.mjs`。Pages 专用入口构建在 pages/out/_worker.js。迁移使用锁定的 Wrangler 4.171.0 执行 `wrangler d1 migrations apply ashare-cycle-research --remote --config pages/wrangler.json`，运行同版本的 `wrangler deploy --config pages/clock/wrangler.json` 发布报告定时器，然后切换到 pages 目录执行 `wrangler pages deploy --branch main`。不能将包含 D1 数据、凭据、个人笔记的文件上传为静态资源。

验证生产环境可运行 `python pages/collector.py --verify`。它验证匿名拦截、伪造身份头拦截、登录、读取真实报告、登出和旧会话失效。采集器需要 Python 3.12、requests、Node.js 24 和 baostock 0.9.4。采集器使用独立的 Python 环境。在 Windows 用可用的 Python 3.12 执行 `python -m venv "$env:LOCALAPPDATA\AShareSite\pages-private\runtime"`，再用该环境的 python.exe 执行 `-m pip install requests baostock==0.9.4`。Windows 计划任务安装脚本为 install-schedule.ps1。若要迁移至常开 Windows 主机，需在新机配置采集密钥和本机运行环境；DPAPI 文件不可直接跨账户解密。

## 覆盖范围

Pages 版本提供浙江近三年候选、交易权限隔离、个人笔记、自选、经核查的专题池、已确认收盘与累计复权、逐项规则、财报、公告、解禁、年度窗口、规则版本、快照、CSV 和 Excel 导出。已存快照可以追溯当时观测数据。在线版尚未完成全沪深股票手动搜索、完整股权关系抽取、指数相对回测及外部通知渠道联调。两份独立工程之间不会自动同步用户笔记。
