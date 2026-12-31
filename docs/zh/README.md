# pattern-ratelimit — 官方文档

**语言：** [English](../en/README.md) · [Español](../es/README.md) · [한국어](../ko/README.md) · [Русский](../ru/README.md) · **中文**

> 版本 2.4 · Node.js ≥ 20 · TypeScript · 零运行时依赖 · MIT

---

## 目录

1. [简介](#1-简介)
2. [为什么需要它](#2-为什么需要它)
3. [安装](#3-安装)
4. [快速开始](#4-快速开始)
5. [理解决策结果](#5-理解决策结果)
6. [配置文件：按接口限流、IP 白名单与豁免接口](#6-配置文件按接口限流ip-白名单与豁免接口)
7. [选项参考](#7-选项参考)
8. [多台服务器：Redis](#8-多台服务器redis)
9. [检测原理](#9-检测原理)
10. [使用示例](#10-使用示例)
11. [调优与误报](#11-调优与误报)
12. [局限性](#12-局限性)
13. [API 参考与 JSDoc](#13-api-参考与-jsdoc)
14. [常见问题](#14-常见问题)

---

## 1. 简介

`pattern-ratelimit` 是一个**面向 Node.js 后端的限流器和机器人检测器**，它同时完成两项工作：

1. **经典限流：** 每个客户端在每个时间窗口内最多 _N_ 个请求（滑动窗口）。屡次违规的客户端每次被封禁的
   时间都会更长（指数退避）。
2. **行为检测：** 为每个客户端保存少量历史记录，并应用 **21 个统计检测器**。即使没有超过限额，它们也能
   识别出伪装成真人的机器。

它可以作为 Express / Connect / `node:http` 中间件使用，也可以在任意框架（Fastify、NestJS、Koa、
Hono、Serverless 等）中作为普通函数调用。

## 2. 为什么需要它

传统限流器只会计数。有耐心的机器人知道这一点，会一直保持在限额之下：

| 机器人的行为                                  | 传统限流器 | pattern-ratelimit            |
| --------------------------------------------- | ---------- | ---------------------------- |
| 一年内每 5 秒请求一次                         | 放行       | 封禁（规律性、周期性）       |
| 5 秒 → 1 分钟 → 2 分钟 → 循环                 | 放行       | 封禁（周期检测）             |
| 为"看起来像人"而随机等待（`random(2s, 10s)`） | 放行       | 封禁（人造随机性）           |
| 故意跳过节拍的 cron                           | 放行       | 封禁（相位锁定）             |
| 每 2 小时突发 10 个请求                       | 放行       | 封禁（会话节奏）             |
| `GET /a → POST /b → GET /a → POST /b…`        | 放行       | challenge / 封禁（重复序列） |
| 以真人般的节奏只请求 `POST /login`            | 放行       | 封禁（路由集中）             |
| 15 个 IP 各请求 6 次，全部是 `POST /login`    | 放行       | 封禁（路由集群攻击）         |
| 探测 `/.env`、`/.git/config`、`/wp-admin`     | 放行       | 封禁（漏洞探测）             |
| 枚举返回 404 的路由                           | 放行       | 封禁（404 扫描）             |
| 对每个路径尝试 GET、POST、PUT、DELETE、PATCH  | 放行       | 封禁（方法篡改）             |
| 多个 IP 运行同一个脚本（僵尸网络）            | 放行       | 封禁（协同攻击）             |

真实用户不受影响：在校准测试中，**600 个模拟真人中有 0 个**仅因请求时间而收到 challenge。

## 3. 安装

```bash
npm install pattern-ratelimit
# 可选，仅在多台服务器时需要：
npm install ioredis   # 或：npm install redis
```

## 4. 快速开始

### Express

```ts
import express from 'express';
import { BotGuard, createMiddleware } from 'pattern-ratelimit';

const guard = new BotGuard({
  rateLimit: { windowMs: '1m', maxRequests: 100 },
});

const app = express();
app.set('trust proxy', 1);
app.use(createMiddleware(guard, { trustedProxyCount: 1 })); // 1 = 前面有一个反向代理
app.get('/', (req, res) => res.send('你好'));
app.listen(3000);
```

### `node:http`

```ts
import { createServer } from 'node:http';
import { BotGuard, createMiddleware } from 'pattern-ratelimit';

const protect = createMiddleware(new BotGuard());
createServer((req, res) => {
  void protect(req, res, () => res.end('ok'));
}).listen(3000);
```

### 任意框架（手动调用）

```ts
const decision = await guard.check(clientIp, { route: `${method} ${path}` });

if (decision.action === 'block') {
  reply
    .status(429)
    .header('Retry-After', Math.ceil((decision.retryAfterMs ?? 0) / 1000))
    .send();
} else if (decision.action === 'challenge') {
  // 显示验证码、要求二次验证、降低客户端速度……
}
// 响应之后上报状态码（启用 404 扫描检测）：
await guard.recordResponse(clientIp, `${method} ${path}`, statusCode);
```

`route` 请使用 `METHOD /path` 格式，**不要**带查询字符串，并对 ID 做归一化（`/users/:id`）。序列、
路由集中、扫描和方法篡改等多个检测器都依赖路由。

## 5. 理解决策结果

`check()` 返回一个 `Decision`：

| 字段           | 含义                                     |
| -------------- | ---------------------------------------- |
| `action`       | `allow`、`challenge` 或 `block`          |
| `reason`       | 原因（见下表）                           |
| `score`        | 机器人概率，范围 `[0, 1]`                |
| `key`          | 客户端键（IPv4，或按 `/64` 分组的 IPv6） |
| `limit`        | 配置的 `maxRequests`（或接口规则的限额） |
| `remaining`    | 当前窗口内剩余的请求数                   |
| `resetAt`      | 窗口重置时间（epoch ms）                 |
| `retryAfterMs` | 封禁时剩余的封禁时间                     |
| `rule`         | 生效的接口规则名称（如有）               |
| `analysis`     | 所有信号的分数和指标（用于日志和调优）   |

| `reason`             | `action`    | 触发条件                                    |
| -------------------- | ----------- | ------------------------------------------- |
| `ok`                 | `allow`     | 看起来是真人                                |
| `allowlisted`        | `allow`     | IP / CIDR / 键在白名单中                    |
| `exempt-route`       | `allow`     | 接口在 `exemptRoutes` 中                    |
| `suspicious-pattern` | `challenge` | 分数 ≥ `challengeThreshold`（0.6）          |
| `rate-limit`         | `block`     | 窗口内请求过多                              |
| `route-rate-limit`   | `block`     | 超出接口限额（`routeLimits`），只封禁该接口 |
| `bot-pattern`        | `block`     | 分数 ≥ `blockThreshold`（0.85）             |
| `coordinated-attack` | `block`     | 多个 IP 共享相同的模式 / 路由 / 序列        |
| `scanning`           | `block`     | 漏洞探测、404 扫描或方法篡改                |
| `blocked`            | `block`     | 之前的封禁仍在生效                          |

封禁时长为 `blockDurationMs · 2^(strikes − 1)`，最长 `maxBlockDurationMs`。持续 `strikeDecayMs` 表现
正常后，违规记录会被清除。

中间件会发送 IETF 标准头 `RateLimit-Limit`、`RateLimit-Remaining`、`RateLimit-Reset`，封禁时还会发送
`Retry-After`。封禁时返回通用的 `429 {"error":"Too Many Requests"}`，分数和原因**绝不会**发送给客户端。
默认情况下 challenge 会继续交给你的处理函数，`req.botGuard` 中保存着决策结果。

## 6. 配置文件：按接口限流、IP 白名单与豁免接口

创建 `ratelimit.config.json`（可从 `ratelimit.config.example.json` 开始）：

```json
{
  "$schema": "./node_modules/pattern-ratelimit/ratelimit.config.schema.json",
  "allowlist": ["127.0.0.1", "::1", "10.0.0.0/8", "192.168.0.0/16", "2001:db8::/32", "service:billing"],
  "exemptRoutes": ["GET /health", "GET /metrics", "/static/**", "POST /webhooks/*", "re:^/public/v[0-9]+/"],
  "rateLimit": { "windowMs": "1m", "maxRequests": 120, "blockDurationMs": "1m", "maxBlockDurationMs": "1d" },
  "routeLimits": [
    { "name": "login", "route": "POST /login", "maxRequests": 6, "window": "1m", "blockDuration": "5m" },
    {
      "name": "password",
      "route": ["POST /password/reset", "POST /password/forgot"],
      "maxRequests": 3,
      "window": "15m"
    },
    { "name": "search", "route": "GET /search", "maxRequests": 30, "window": "1m" },
    { "name": "api", "route": "/api/**", "maxRequests": 60, "window": "1m" },
    {
      "name": "exports",
      "route": "POST /reports/*/export",
      "maxRequests": 5,
      "window": "1h",
      "detection": false
    }
  ],
  "detection": { "challengeThreshold": 0.6, "blockThreshold": 0.85 },
  "middleware": { "trustedProxyCount": 1, "failOpen": true }
}
```

```ts
import { BotGuard, createMiddleware, loadConfigFile } from 'pattern-ratelimit';

const config = loadConfigFile(); // 路径参数 → $RATELIMIT_CONFIG → ./ratelimit.config.json
const guard = new BotGuard({ ...config.guard });
app.use(createMiddleware(guard, config.middleware));
```

### `allowlist`：不受限制的客户端

| 条目                 | 匹配                                      |
| -------------------- | ----------------------------------------- |
| `203.0.113.7`、`::1` | 该地址                                    |
| `10.0.0.0/8`         | 该网段内的所有 IPv4                       |
| `2001:db8::/32`      | 该网段内的所有 IPv6                       |
| `service:billing`    | 完全相同的键（配合自定义 `keyGenerator`） |

### `exemptRoutes`：不受限制的接口

格式：`[METHOD ]/path`。

| 模式                   | 匹配                                                    |
| ---------------------- | ------------------------------------------------------- |
| `GET /health`          | 仅 `GET /health`（也包括 `GET /health?full=1`）         |
| `/health`              | 任意方法的 `/health`                                    |
| `* /webhooks/*`        | `/webhooks/stripe`、`/webhooks/github`（一个路径段）    |
| `/static/**`           | `/static/css/site.css`、`/static/js/a/b.js`（任意深度） |
| `re:^/public/v[0-9]+/` | 对路径使用正则表达式                                    |

白名单和豁免接口的请求**既不限流也不记录**。文件在启动时校验，**未知的键会报错**，因此 `"alowlist"`
这样的拼写错误绝不会悄悄关闭防护。JSON Schema 可在 VS Code 中提供自动补全和校验。

> ⚠️ 豁免接口**完全没有限额**。只豁免健康检查、静态文件、签名 webhook 这类开销小的路由。切勿豁免
> 登录、搜索或结账接口。

同样的列表也可以在代码中传入：`new BotGuard({ allowlist: [...], exemptRoutes: [...] })`，或者注入你
自己的 `ExemptionPolicy`（例如基于数据库）。

### `routeLimits`：为每个接口设置不同限额

全局 `rateLimit` 作用于客户端的所有请求。`routeLimits` 为**每个接口增加独立限额**，例如登录每分钟 6 次、
搜索每分钟 30 次、API 每分钟 60 次：

| 字段               | 必填 | 说明                                                       |
| ------------------ | ---- | ---------------------------------------------------------- |
| `route`            | 是   | 一个或多个模式（语法与 `exemptRoutes` 相同）               |
| `maxRequests`      | 是   | 每个 `window` 允许的请求数                                 |
| `window`           | 是   | 窗口长度（`"30s"`、`"1m"`、`"1h"`……）                      |
| `name`             | 否   | 固定名称，重启或调整顺序后计数器仍然保留。默认值：模式本身 |
| `blockDuration`    | 否   | 超限时的首次封禁时长。默认值：全局 `blockDurationMs`       |
| `maxBlockDuration` | 否   | 指数退避的上限。默认值：全局 `maxBlockDurationMs`          |
| `strikeDecay`      | 否   | 清除违规记录所需的正常时长。默认值：全局 `strikeDecayMs`   |
| `detection`        | 否   | `false` = 只做请求量限制，不在这些接口上做机器人检测       |

- **第一条匹配的规则生效。** 把具体规则（`POST /login`）放在宽泛规则（`/api/**`）之前。
- 超出接口限额**只会封禁该接口**（原因 `route-rate-limit`），网站其余部分照常工作。再次违规时封禁时长
  翻倍，与全局限额相同。
- 全局限额仍然生效，客户端的总请求数永远不会超过 `rateLimit.maxRequests`。
- `decision.limit` 和 `decision.remaining`（以及 `RateLimit-*` 头）以接口规则为准，`decision.rule`
  保存规则名称。

同样的规则也可以在代码中使用：

```ts
new BotGuard({
  rateLimit: { maxRequests: 300, windowMs: '1m' },
  routeLimits: [
    { name: 'login', route: 'POST /login', maxRequests: 6, window: '1m', blockDuration: '5m' },
    { name: 'api', route: '/api/**', maxRequests: 60, window: '1m' },
  ],
});
```

### 时长写法

无论在文件还是代码中，所有时长都可以写成**毫秒**（`60000`）或**易读的字符串**：`"500ms"`、`"30s"`、
`"1m"`、`"1h30m"`、`"12h"`、`"7d"`、`"2w"`。适用于 `rateLimit.*Ms`、`stateTtlMs` 以及 `routeLimits`
中的所有时长。同时导出了 `parseDuration('1h30m')`。

## 7. 选项参考

### `new BotGuard(options)`

| 选项              | 默认值                      | 说明                                                 |
| ----------------- | --------------------------- | ---------------------------------------------------- |
| `store`           | `MemoryStore`               | 状态存储（`MemoryStore`、`RedisStore` 或自定义实现） |
| `rateLimit`       | 见下文                      | 全局请求量限额                                       |
| `routeLimits`     | `[]`                        | 按接口限额（见第 6 节）                              |
| `detection`       | 见下文                      | 检测器的阈值、权重和参数                             |
| `allowlist`       | `[]`                        | 不受限制的 IP、CIDR 网段或键                         |
| `exemptRoutes`    | `[]`                        | 不受限制的接口模式                                   |
| `exemptions`      | 列表策略                    | 自定义 `ExemptionPolicy`（替代以上两个列表）         |
| `fingerprints`    | `MemoryFingerprintRegistry` | 用于多 IP 攻击的共享注册表，或 `false`               |
| `detectors`       | 21 个内置检测器             | 替换或扩展 `SignalDetector`                          |
| `fusion`          | `NoisyOrFusion`             | 信号的合并方式                                       |
| `blockPolicy`     | `ExponentialBackoffPolicy`  | 封禁时长策略                                         |
| `routeClassifier` | 探测模式目录                | 判断哪些路径属于漏洞探测                             |
| `ipv6SubnetBits`  | `64`                        | IPv6 分组前缀                                        |
| `stateTtlMs`      | 7 天                        | 不活跃客户端的保留时长（毫秒或 `"7d"`）              |
| `now`             | `Date.now`                  | 时钟（用于测试）                                     |
| `onDecision`      | —                           | 每次决策的回调（日志、指标）                         |

**`rateLimit`：** `windowMs` 60 000 · `maxRequests` 100 · `blockDurationMs` 60 000 ·
`maxBlockDurationMs` 86 400 000 · `strikeDecayMs` 86 400 000。所有 `*Ms` 字段也接受 `"1m"` 等写法。

**`detection`（常用项）：** `enabled` true · `historySize` 120 · `minSamples` 8 ·
`challengeThreshold` 0.6 · `blockThreshold` 0.85 · `weights.<信号>` · 以及每个检测器各自的配置段
（`sequence`、`routeFocus`、`routeSwarm`、`scanning`、`methods`、`quantization`、`sessions`……）。
所有字段都在 `DetectionConfig` 中有文档（见 [API 参考](#13-api-参考与-jsdoc)）。

方法：`check(identifier, { route })`、`recordResponse(identifier, route, status)`、
`analyze(identifier)`、`inspect(identifier)`、`reset(identifier)`、`resolveKey(identifier)`。

### `createMiddleware(guard, options)`

| 选项                | 默认值 | 说明                                          |
| ------------------- | ------ | --------------------------------------------- |
| `trustedProxyCount` | `0`    | 前置代理数量。为 `0` 时忽略 `X-Forwarded-For` |
| `trackRoutes`       | `true` | 上报 `METHOD /path`，或传入用于归一化的函数   |
| `trackResponses`    | `true` | 上报最终状态码（404 扫描检测）                |
| `keyGenerator`      | IP     | 自定义键（API key、用户 ID……）                |
| `standardHeaders`   | `true` | 发送 `RateLimit-*` 头                         |
| `statusCode`        | `429`  | 封禁时的状态码                                |
| `onBlocked`         | —      | 自定义封禁响应                                |
| `onChallenge`       | —      | 自定义 challenge 处理（例如跳转到验证码页面） |
| `failOpen`          | `true` | 存储故障时放行流量（`false`：将错误继续传递） |
| `onError`           | —      | 接收内部错误通知                              |

## 8. 多台服务器：Redis

有多个实例时，通过 Redis 共享状态和指纹：

```ts
import Redis from 'ioredis';
import { BotGuard, RedisStore, RedisFingerprintRegistry, fromIoRedis } from 'pattern-ratelimit';

const adapter = fromIoRedis(new Redis(process.env.REDIS_URL));
const guard = new BotGuard({
  store: new RedisStore({ adapter, prefix: 'prl:' }),
  fingerprints: new RedisFingerprintRegistry({ adapter }),
});
```

使用 `redis` 包时请用 `fromNodeRedis(client)`。从 Redis 读取的数据有大小限制，并会按结构校验。Redis
宕机时，中间件默认放行流量（`failOpen`）。

## 9. 检测原理

每个客户端都有一份大小固定的历史：最近 120 个时间戳、活跃时段、会话、哈希后的路由、请求方法和响应
状态码。每个客户端占用的内存是恒定的。每次请求时，21 个检测器各自给出 `[0, 1]` 范围内的分数：

| 类别         | 检测器                                                                                                                                                                                      | 识别对象                         |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------- |
| **时间特征** | `regularity`（变异系数）、`entropy`（香农熵）、`periodicity`（周期）、`autocorrelation`、`sampleEntropy`、`complexity`（Lempel–Ziv）、`predictability`（马尔可夫）、`phaseLock`（瑞利检验） | 固定间隔、循环、cron             |
| **反规避**   | `quantization`（`sleep(randint())`）、`syntheticRandomness`（Kolmogorov–Smirnov + 记忆性）                                                                                                  | 伪造随机性的机器人               |
| **行为**     | `continuity`（全天候）、`sessionCadence`、`sessionUniformity`、`navigation`、`sequence`、`coordination`、`routeFocus`、`routeSwarm`                                                         | 突发、脚本、循环、僵尸网络、集群 |
| **侦察**     | `probing`（`/.env`、`/wp-admin`……）、`notFound`（404 的 Wilson 下界）、`methodTampering`                                                                                                    | 扫描器、路由与方法枚举           |

分数通过加权 **noisy-OR** 合并，所以一个强信号就足够了。统计检测器还会按样本量进行置信度缩放，因此
少量请求永远不会导致任何人被封禁：

```
score = 1 − (1 − P_统计 · (1 − e^(−n/12))) · (1 − P_即时)
```

侦察类检测器是_即时_生效的：对 `/.env` 的请求从第一次起就会计入。

**同一请求，不同方法。** 每条路由也会**去掉方法后**再分析一次，因此轮换使用 `POST /login`、
`PUT /login`、`PATCH /login` 无法绕过路由集中、集群和序列检测。

**小样本保护**（Bonferroni 校正、Wilson 下界、最小匹配数）可以防止历史较短的真实用户被误判。

## 10. 使用示例

**防止登录接口被撞库**

```ts
const loginGuard = new BotGuard({ rateLimit: { windowMs: '1m', maxRequests: 10 } });

app.post(
  '/login',
  createMiddleware(loginGuard, {
    onChallenge: (req, res) => res.status(401).json({ captcha: true }),
  }),
  loginHandler,
);
```

更简单的做法是在配置文件中使用 `routeLimits`：`{ "route": "POST /login", "maxRequests": 6, "window": "1m" }`。

**部署在 Cloudflare 或负载均衡器之后**：把 `trustedProxyCount` 设为准确的代理数量。永远不要信任来自
互联网的 `X-Forwarded-For`。

**用 API key 代替 IP 作为键**

```ts
createMiddleware(guard, { keyGenerator: (req) => req.headers['x-api-key'] as string | undefined });
```

**归一化动态路由**（避免虚假的"404 扫描"，并让序列检测保持有效）

```ts
createMiddleware(guard, { trackRoutes: (req) => `${req.method} ${req.route?.path ?? req.path}` });
```

**日志与指标**

```ts
new BotGuard({
  onDecision: (d) => d.action !== 'allow' && logger.warn({ key: d.key, reason: d.reason, score: d.score }),
});
```

**自定义检测器**

```ts
import { createDefaultDetectors, type SignalDetector } from 'pattern-ratelimit';

const nightOwl: SignalDetector = {
  name: 'nightOwl',
  weight: 0.5,
  evaluate: (features) => ({ score: features.activeHours.length > 20 ? 1 : 0 }),
};
new BotGuard({ detectors: [...createDefaultDetectors(), nightOwl] });
```

## 11. 调优与误报

- **查看 `decision.analysis.signals`**，找出是哪个检测器触发的，然后降低它的权重
  （`detection.weights.<名称>`）或调整对应配置段。
- **监控和健康检查**本身就是周期性的：把它们的 IP 加入白名单，或豁免它们的接口。
- **轮询接口**（通知、仪表盘）：加入 `detection.routeFocus.ignoreRoutes`。
- **在列表页和详情页之间来回切换的用户**会产生 `A → B → A → B`。这种情况最多只会触发 `challenge`。
  如果你的应用中这种模式很常见，请调高 `detection.sequence.minExcessTwoStep`。
- **你的后端确实提供 `.php`**：从 `detection.scanning.probePatterns` 中移除该规则。
- **时钟没有毫秒精度**：关闭 `detection.quantization`。
- **有机器人漏网**：增大 `historySize` 或降低 `blockThreshold`。
- **不同接口需要不同限额**：使用 `routeLimits`。

## 12. 局限性

- 如果机器人从类似真人的分布中抽取随机等待时间，那么仅凭时间**无法**区分它。它最多只会收到
  `challenge`，其余部分由路由、连续性和协同信号覆盖。
- 探测模式目录能拦截通用扫描器，但拦不住只请求真实路由的定向攻击者。
- 检测需要历史数据：统计检测器在 `minSamples`（8）个请求之后才开始工作。
- 对高价值接口，请结合身份认证和业务限额一起使用。

完整的威胁模型见 [SECURITY.md](../../SECURITY.md)。

## 13. API 参考与 JSDoc

所有公开和内部声明都带有英文 JSDoc。生成 HTML 参考文档：

```bash
npm run docs        # → docs/api/index.html
npm run docs:check  # 只要有导出符号缺少文档就失败
npm run docs:audit  # 只要有声明缺少文档或文件缺少头注释就失败
```

## 14. 常见问题

**会拖慢请求吗？** 分析的复杂度是 O(历史长度)，作用在有界数组上（120 条）。耗时从几微秒到几毫秒，
使用 `MemoryStore` 时不会产生网络调用。

**会保存个人数据吗？** 路由以哈希形式保存，从不保存原始 URL。状态在 `stateTtlMs` 后过期。

**被封禁的客户端再次访问会怎样？** 会再次被封禁，时长翻倍，最长 `maxBlockDurationMs`。

**可以手动解封吗？** `await guard.reset(ip)`。

**支持 IPv6 吗？** 支持。默认按 `/64` 分组，因为一个用户通常拥有整个 `/64`。

---

作者：**Andres Gutierrez Velez** · 许可证：[MIT](../../LICENSE)
