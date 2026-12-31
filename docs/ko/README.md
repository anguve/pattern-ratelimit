# pattern-ratelimit — 공식 문서

**언어:** [English](../en/README.md) · [Español](../es/README.md) · **한국어** · [Русский](../ru/README.md) · [中文](../zh/README.md)

> 버전 2.4 · Node.js ≥ 20 · TypeScript · 런타임 의존성 없음 · MIT

---

## 목차

1. [소개](#1-소개)
2. [왜 필요한가](#2-왜-필요한가)
3. [설치](#3-설치)
4. [빠른 시작](#4-빠른-시작)
5. [결정(Decision) 이해하기](#5-결정decision-이해하기)
6. [설정 파일: 엔드포인트별 한도, 허용 IP와 예외 엔드포인트](#6-설정-파일-엔드포인트별-한도-허용-ip와-예외-엔드포인트)
7. [옵션 레퍼런스](#7-옵션-레퍼런스)
8. [여러 서버: Redis](#8-여러-서버-redis)
9. [탐지 원리](#9-탐지-원리)
10. [레시피](#10-레시피)
11. [튜닝과 오탐](#11-튜닝과-오탐)
12. [한계](#12-한계)
13. [API 레퍼런스와 JSDoc](#13-api-레퍼런스와-jsdoc)
14. [자주 묻는 질문](#14-자주-묻는-질문)

---

## 1. 소개

`pattern-ratelimit`은 **Node.js 백엔드용 레이트 리미터이자 봇 탐지기**입니다. 두 가지 일을 합니다.

1. **기본 레이트 리밋:** 클라이언트마다 윈도우당 최대 _N_개의 요청을 허용합니다(슬라이딩 윈도우).
   다시 돌아오는 클라이언트는 매번 더 오래 차단됩니다(지수 백오프).
2. **행동 기반 탐지:** 클라이언트마다 작은 기록을 유지하고 **21개의 통계적 탐지기**를 적용합니다.
   한도를 넘지 않더라도 사람인 척하는 기계를 찾아냅니다.

Express / Connect / `node:http` 미들웨어로 쓰거나, 어떤 프레임워크(Fastify, NestJS, Koa, Hono,
서버리스 등)에서든 일반 함수로 호출할 수 있습니다.

## 2. 왜 필요한가

기존 리미터는 요청 수만 셉니다. 인내심 있는 봇은 이를 알고 한도 아래에 머뭅니다.

| 봇의 행동                                           | 기존 리미터 | pattern-ratelimit              |
| --------------------------------------------------- | ----------- | ------------------------------ |
| 1년 동안 5초마다 한 번씩 요청                       | 통과        | 차단 (규칙성, 주기성)          |
| 5초 → 1분 → 2분 → 반복                              | 통과        | 차단 (주기 탐지)               |
| "사람처럼 보이려고" 무작위 대기 (`random(2s, 10s)`) | 통과        | 차단 (인위적 무작위성)         |
| 일부러 박자를 건너뛰는 cron                         | 통과        | 차단 (위상 고정)               |
| 2시간마다 10개 요청 버스트                          | 통과        | 차단 (세션 주기)               |
| `GET /a → POST /b → GET /a → POST /b…`              | 통과        | challenge / 차단 (반복 시퀀스) |
| 사람 같은 타이밍으로 `POST /login`만 호출           | 통과        | 차단 (경로 집중)               |
| 15개 IP가 각각 6번씩 `POST /login` 호출             | 통과        | 차단 (경로 스웜)               |
| `/.env`, `/.git/config`, `/wp-admin` 탐색           | 통과        | 차단 (취약점 탐색)             |
| 404를 반환하는 경로 열거                            | 통과        | 차단 (404 스캔)                |
| 경로마다 GET, POST, PUT, DELETE, PATCH 시도         | 통과        | 차단 (메서드 변조)             |
| 여러 IP에서 같은 스크립트 실행 (봇넷)               | 통과        | 차단 (협조 공격)               |

실제 사람은 영향을 받지 않습니다. 보정 테스트에서 **시뮬레이션된 사람 600명 중 0명**이 타이밍만으로
challenge를 받았습니다.

## 3. 설치

```bash
npm install pattern-ratelimit
# 선택 사항, 서버가 여러 대일 때만:
npm install ioredis   # 또는: npm install redis
```

## 4. 빠른 시작

### Express

```ts
import express from 'express';
import { BotGuard, createMiddleware } from 'pattern-ratelimit';

const guard = new BotGuard({
  rateLimit: { windowMs: 60_000, maxRequests: 100 },
});

const app = express();
app.set('trust proxy', 1);
app.use(createMiddleware(guard, { trustedProxyCount: 1 })); // 1 = 앞단 리버스 프록시 1개
app.get('/', (req, res) => res.send('hello'));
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

### 모든 프레임워크 (직접 호출)

```ts
const decision = await guard.check(clientIp, { route: `${method} ${path}` });

if (decision.action === 'block') {
  reply
    .status(429)
    .header('Retry-After', Math.ceil((decision.retryAfterMs ?? 0) / 1000))
    .send();
} else if (decision.action === 'challenge') {
  // CAPTCHA 표시, 2FA 요구, 속도 제한 등
}
// 응답한 뒤 상태 코드를 보고합니다 (404 스캔 탐지 활성화):
await guard.recordResponse(clientIp, `${method} ${path}`, statusCode);
```

`route`는 쿼리 문자열 **없이** `METHOD /path` 형식으로 전달하고, ID는 정규화하세요(`/users/:id`).
시퀀스, 경로 집중, 스캔, 메서드 변조 등 여러 탐지기가 경로에 의존합니다.

## 5. 결정(Decision) 이해하기

`check()`는 `Decision`을 반환합니다.

| 필드           | 의미                                         |
| -------------- | -------------------------------------------- |
| `action`       | `allow`, `challenge`, `block`                |
| `reason`       | 이유 (아래 표)                               |
| `score`        | `[0, 1]` 범위의 봇 확률                      |
| `key`          | 클라이언트 키 (IPv4, 또는 `/64`로 묶인 IPv6) |
| `limit`        | 설정된 `maxRequests`                         |
| `remaining`    | 현재 윈도우에서 남은 요청 수                 |
| `resetAt`      | 윈도우 초기화 시각 (epoch ms)                |
| `retryAfterMs` | 차단 시 남은 차단 시간                       |
| `rule`         | 적용된 엔드포인트 규칙 이름 (있는 경우)      |
| `analysis`     | 모든 신호의 점수와 지표 (로그, 튜닝용)       |

| `reason`             | `action`    | 발생 조건                                                   |
| -------------------- | ----------- | ----------------------------------------------------------- |
| `ok`                 | `allow`     | 사람으로 보임                                               |
| `allowlisted`        | `allow`     | 허용 목록의 IP / CIDR / 키                                  |
| `exempt-route`       | `allow`     | `exemptRoutes`에 있는 엔드포인트                            |
| `suspicious-pattern` | `challenge` | 점수 ≥ `challengeThreshold` (0.6)                           |
| `rate-limit`         | `block`     | 윈도우 내 요청 과다                                         |
| `route-rate-limit`   | `block`     | 엔드포인트 한도(`routeLimits`) 초과, 해당 엔드포인트만 차단 |
| `bot-pattern`        | `block`     | 점수 ≥ `blockThreshold` (0.85)                              |
| `coordinated-attack` | `block`     | 여러 IP가 같은 패턴/경로/시퀀스를 공유                      |
| `scanning`           | `block`     | 취약점 탐색, 404 스캔 또는 메서드 변조                      |
| `blocked`            | `block`     | 이전 차단이 아직 진행 중                                    |

차단 시간은 `blockDurationMs · 2^(strikes − 1)`이며 최대 `maxBlockDurationMs`입니다. 정상 행동이
`strikeDecayMs` 동안 이어지면 위반 횟수는 초기화됩니다.

미들웨어는 IETF 헤더 `RateLimit-Limit`, `RateLimit-Remaining`, `RateLimit-Reset`을 보내고, 차단 시에는
`Retry-After`도 함께 보냅니다. 차단 응답은 일반적인 `429 {"error":"Too Many Requests"}`이며, 점수와
이유는 클라이언트에 **절대** 노출되지 않습니다. 기본적으로 challenge는 다음 핸들러로 계속 진행되고,
`req.botGuard`에 결정이 담깁니다.

## 6. 설정 파일: 엔드포인트별 한도, 허용 IP와 예외 엔드포인트

`ratelimit.config.json`을 만드세요(`ratelimit.config.example.json`에서 시작).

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

const config = loadConfigFile(); // 경로 인자 → $RATELIMIT_CONFIG → ./ratelimit.config.json
const guard = new BotGuard({ ...config.guard });
app.use(createMiddleware(guard, config.middleware));
```

### `allowlist`: 제한 없는 클라이언트

| 항목                 | 일치 대상                                         |
| -------------------- | ------------------------------------------------- |
| `203.0.113.7`, `::1` | 해당 주소                                         |
| `10.0.0.0/8`         | 범위 내 모든 IPv4                                 |
| `2001:db8::/32`      | 범위 내 모든 IPv6                                 |
| `service:billing`    | 정확히 그 키 (사용자 정의 `keyGenerator` 사용 시) |

### `exemptRoutes`: 제한 없는 엔드포인트

형식: `[METHOD ]/path`.

| 패턴                   | 일치 대상                                               |
| ---------------------- | ------------------------------------------------------- |
| `GET /health`          | `GET /health`만 (`GET /health?full=1`도 포함)           |
| `/health`              | 모든 메서드의 `/health`                                 |
| `* /webhooks/*`        | `/webhooks/stripe`, `/webhooks/github` (세그먼트 하나)  |
| `/static/**`           | `/static/css/site.css`, `/static/js/a/b.js` (깊이 무관) |
| `re:^/public/v[0-9]+/` | 경로에 대한 정규식                                      |

허용 목록과 예외 엔드포인트의 요청은 **제한도 기록도 되지 않습니다**. 파일은 시작할 때 검증되며
**알 수 없는 키는 오류**입니다. 그래서 `"alowlist"` 같은 오타 때문에 보호가 조용히 꺼지는 일은
없습니다. JSON Schema가 VS Code에서 자동 완성과 검증을 제공합니다.

> ⚠️ 예외 엔드포인트에는 **아무런 제한이 없습니다**. 헬스 체크, 정적 파일, 서명된 웹훅처럼 가벼운
> 경로만 예외로 두세요. 로그인, 검색, 결제는 절대 예외로 두지 마세요.

같은 목록을 코드로 전달할 수도 있습니다(`new BotGuard({ allowlist: [...], exemptRoutes: [...] })`).
데이터베이스 기반 같은 사용자 정의 `ExemptionPolicy`를 주입할 수도 있습니다.

### `routeLimits`: 엔드포인트마다 다른 한도

전역 `rateLimit`은 클라이언트의 모든 요청에 적용됩니다. `routeLimits`는 **엔드포인트별 독립 한도**를
추가합니다. 예를 들어 로그인은 분당 6회, 검색은 분당 30회, API는 분당 60회로 설정할 수 있습니다.

| 필드               | 필수   | 설명                                                                 |
| ------------------ | ------ | -------------------------------------------------------------------- |
| `route`            | 예     | 패턴 또는 패턴 목록 (`exemptRoutes`와 같은 문법)                     |
| `maxRequests`      | 예     | `window`당 허용 요청 수                                              |
| `window`           | 예     | 윈도우 길이 (`"30s"`, `"1m"`, `"1h"` 등)                             |
| `name`             | 아니요 | 고정 이름. 재시작이나 순서 변경 후에도 카운터가 유지됨. 기본값: 패턴 |
| `blockDuration`    | 아니요 | 초과 시 첫 차단 시간. 기본값: 전역 `blockDurationMs`                 |
| `maxBlockDuration` | 아니요 | 지수 백오프 상한. 기본값: 전역 `maxBlockDurationMs`                  |
| `strikeDecay`      | 아니요 | 위반 기록이 초기화되는 정상 기간. 기본값: 전역 `strikeDecayMs`       |
| `detection`        | 아니요 | `false` = 요청량 한도만 적용, 해당 엔드포인트에서 봇 탐지 안 함      |

- **처음 일치하는 규칙이 적용됩니다.** 구체적인 규칙(`POST /login`)을 넓은 규칙(`/api/**`)보다 앞에 두세요.
- 엔드포인트 한도를 초과하면 **그 엔드포인트만 차단됩니다**(이유 `route-rate-limit`). 사이트의 나머지는
  계속 작동합니다. 반복 위반 시 전역 한도와 마찬가지로 차단 시간이 두 배가 됩니다.
- 전역 한도도 계속 적용되므로 클라이언트는 전체적으로 `rateLimit.maxRequests`를 넘을 수 없습니다.
- `decision.limit`과 `decision.remaining`(그리고 `RateLimit-*` 헤더)은 엔드포인트 규칙 기준이며,
  `decision.rule`에 규칙 이름이 담깁니다.

같은 규칙을 코드에서도 쓸 수 있습니다.

```ts
new BotGuard({
  rateLimit: { maxRequests: 300, windowMs: '1m' },
  routeLimits: [
    { name: 'login', route: 'POST /login', maxRequests: 6, window: '1m', blockDuration: '5m' },
    { name: 'api', route: '/api/**', maxRequests: 60, window: '1m' },
  ],
});
```

### 기간 표기

파일이든 코드든 모든 기간 값에는 **밀리초**(`60000`) 또는 **읽기 쉬운 문자열**을 쓸 수 있습니다.
`"500ms"`, `"30s"`, `"1m"`, `"1h30m"`, `"12h"`, `"7d"`, `"2w"`. `rateLimit.*Ms`, `stateTtlMs`, 그리고
`routeLimits`의 모든 기간에 적용됩니다. `parseDuration('1h30m')`도 export됩니다.

## 7. 옵션 레퍼런스

### `new BotGuard(options)`

| 옵션              | 기본값                      | 설명                                                      |
| ----------------- | --------------------------- | --------------------------------------------------------- |
| `store`           | `MemoryStore`               | 상태 저장소 (`MemoryStore`, `RedisStore`, 또는 직접 구현) |
| `rateLimit`       | 아래 참조                   | 요청량 한도                                               |
| `detection`       | 아래 참조                   | 탐지기 임계값, 가중치, 파라미터                           |
| `allowlist`       | `[]`                        | 제한 없는 IP, CIDR 범위, 키                               |
| `exemptRoutes`    | `[]`                        | 제한 없는 엔드포인트 패턴                                 |
| `routeLimits`     | `[]`                        | 엔드포인트별 한도 (6절 참조)                              |
| `exemptions`      | 목록 정책                   | 사용자 정의 `ExemptionPolicy` (두 목록을 대체)            |
| `fingerprints`    | `MemoryFingerprintRegistry` | 다중 IP 공격용 공유 레지스트리, 또는 `false`              |
| `detectors`       | 기본 21개                   | `SignalDetector` 교체 또는 확장                           |
| `fusion`          | `NoisyOrFusion`             | 신호 결합 방식                                            |
| `blockPolicy`     | `ExponentialBackoffPolicy`  | 차단 지속 시간                                            |
| `routeClassifier` | 탐색 패턴 카탈로그          | 어떤 경로가 취약점 탐색인지 판단                          |
| `ipv6SubnetBits`  | `64`                        | IPv6 그룹 접두사                                          |
| `stateTtlMs`      | 7일                         | 비활성 클라이언트를 기억하는 기간                         |
| `now`             | `Date.now`                  | 시계 (테스트용)                                           |
| `onDecision`      | —                           | 모든 결정에 대한 콜백 (로그, 지표)                        |

**`rateLimit`:** `windowMs` 60 000 · `maxRequests` 100 · `blockDurationMs` 60 000 ·
`maxBlockDurationMs` 86 400 000 · `strikeDecayMs` 86 400 000.

**`detection` (주요 항목):** `enabled` true · `historySize` 120 · `minSamples` 8 ·
`challengeThreshold` 0.6 · `blockThreshold` 0.85 · `weights.<signal>` · 탐지기별 섹션
(`sequence`, `routeFocus`, `routeSwarm`, `scanning`, `methods`, `quantization`, `sessions` 등). 모든
필드는 `DetectionConfig`에 문서화되어 있습니다([API 레퍼런스](#13-api-레퍼런스와-jsdoc) 참조).

메서드: `check(identifier, { route })`, `recordResponse(identifier, route, status)`,
`analyze(identifier)`, `inspect(identifier)`, `reset(identifier)`, `resolveKey(identifier)`.

### `createMiddleware(guard, options)`

| 옵션                | 기본값 | 설명                                                |
| ------------------- | ------ | --------------------------------------------------- |
| `trustedProxyCount` | `0`    | 앞단 프록시 수. `0`이면 `X-Forwarded-For` 무시      |
| `trackRoutes`       | `true` | `METHOD /path` 보고, 또는 정규화 함수               |
| `trackResponses`    | `true` | 최종 상태 코드 보고 (404 스캔 탐지)                 |
| `keyGenerator`      | IP     | 사용자 정의 키 (API 키, 사용자 ID 등)               |
| `standardHeaders`   | `true` | `RateLimit-*` 헤더 전송                             |
| `statusCode`        | `429`  | 차단 시 상태 코드                                   |
| `onBlocked`         | —      | 사용자 정의 차단 응답                               |
| `onChallenge`       | —      | 사용자 정의 challenge 처리 (예: CAPTCHA로 리디렉션) |
| `failOpen`          | `true` | 저장소 장애 시 트래픽 통과 (`false`: 오류 전달)     |
| `onError`           | —      | 내부 오류 알림                                      |

## 8. 여러 서버: Redis

인스턴스가 여러 개라면 Redis로 상태와 지문을 공유하세요.

```ts
import Redis from 'ioredis';
import { BotGuard, RedisStore, RedisFingerprintRegistry, fromIoRedis } from 'pattern-ratelimit';

const adapter = fromIoRedis(new Redis(process.env.REDIS_URL));
const guard = new BotGuard({
  store: new RedisStore({ adapter, prefix: 'prl:' }),
  fingerprints: new RedisFingerprintRegistry({ adapter }),
});
```

`redis` 패키지는 `fromNodeRedis(client)`를 사용하세요. Redis에서 읽은 데이터는 크기가 제한되고
스키마로 검증됩니다. Redis가 다운되면 미들웨어는 기본적으로 트래픽을 통과시킵니다(`failOpen`).

## 9. 탐지 원리

각 클라이언트는 크기가 제한된 기록을 가집니다. 최근 120개의 타임스탬프, 활동 시간대, 세션, 해시된
경로, 메서드, 응답 상태 코드입니다. 클라이언트당 메모리는 일정합니다. 요청마다 21개의 탐지기가 각각
`[0, 1]` 범위의 점수를 냅니다.

| 분류          | 탐지기                                                                                                                                                                         | 잡아내는 것                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------- |
| **타이밍**    | `regularity` (CV), `entropy` (Shannon), `periodicity` (주기), `autocorrelation`, `sampleEntropy`, `complexity` (Lempel–Ziv), `predictability` (Markov), `phaseLock` (Rayleigh) | 고정 간격, 주기, cron              |
| **회피 방지** | `quantization` (`sleep(randint())`), `syntheticRandomness` (Kolmogorov–Smirnov + 메모리)                                                                                       | 무작위성을 흉내 내는 봇            |
| **행동**      | `continuity` (24/7), `sessionCadence`, `sessionUniformity`, `navigation`, `sequence`, `coordination`, `routeFocus`, `routeSwarm`                                               | 버스트, 스크립트, 루프, 봇넷, 스웜 |
| **정찰**      | `probing` (`/.env`, `/wp-admin` 등), `notFound` (404에 대한 Wilson 하한), `methodTampering`                                                                                    | 스캐너, 경로·메서드 열거           |

점수는 가중치 **noisy-OR**로 결합되므로 강한 신호 하나면 충분합니다. 통계 탐지기는 표본 크기에 따른
신뢰도로도 조정되어, 요청 몇 개만으로는 누구도 차단되지 않습니다.

```
score = 1 − (1 − P_통계 · (1 − e^(−n/12))) · (1 − P_즉시)
```

정찰 탐지기는 _즉시_ 작동합니다. `/.env` 요청은 첫 요청부터 반영됩니다.

**같은 요청, 다른 메서드.** 모든 경로는 **메서드를 뺀 상태로도** 분석됩니다. 그래서 `POST /login`,
`PUT /login`, `PATCH /login`을 번갈아 써도 경로 집중, 스웜, 시퀀스 탐지를 피할 수 없습니다.

**작은 표본 보호 장치**(Bonferroni 보정, Wilson 하한, 최소 일치 수) 덕분에 기록이 짧은 실제 사용자가
오탐되지 않습니다.

## 10. 레시피

**크리덴셜 스터핑으로부터 로그인 보호**

```ts
const loginGuard = new BotGuard({ rateLimit: { windowMs: 60_000, maxRequests: 10 } });

app.post(
  '/login',
  createMiddleware(loginGuard, {
    onChallenge: (req, res) => res.status(401).json({ captcha: true }),
  }),
  loginHandler,
);
```

**Cloudflare나 로드 밸런서 뒤에서**: `trustedProxyCount`를 정확한 프록시 수로 설정하세요. 인터넷에서
온 `X-Forwarded-For`는 절대 신뢰하지 마세요.

**IP 대신 API 키로 식별**

```ts
createMiddleware(guard, { keyGenerator: (req) => req.headers['x-api-key'] as string | undefined });
```

**동적 경로 정규화** (가짜 "404 스캔"을 막고 시퀀스를 의미 있게 유지)

```ts
createMiddleware(guard, { trackRoutes: (req) => `${req.method} ${req.route?.path ?? req.path}` });
```

**로그와 지표**

```ts
new BotGuard({
  onDecision: (d) => d.action !== 'allow' && logger.warn({ key: d.key, reason: d.reason, score: d.score }),
});
```

**사용자 정의 탐지기**

```ts
import { createDefaultDetectors, type SignalDetector } from 'pattern-ratelimit';

const nightOwl: SignalDetector = {
  name: 'nightOwl',
  weight: 0.5,
  evaluate: (features) => ({ score: features.activeHours.length > 20 ? 1 : 0 }),
};
new BotGuard({ detectors: [...createDefaultDetectors(), nightOwl] });
```

## 11. 튜닝과 오탐

- **`decision.analysis.signals`를 확인**해 어떤 탐지기가 작동했는지 보고, 그 가중치를
  (`detection.weights.<name>`) 낮추거나 해당 섹션을 조정하세요.
- **모니터링과 헬스 체크**는 본래 주기적입니다. IP를 허용 목록에 넣거나 엔드포인트를 예외로 두세요.
- **폴링 엔드포인트**(알림, 대시보드)는 `detection.routeFocus.ignoreRoutes`에 추가하세요.
- **목록과 상세 페이지를 오가는 사용자**는 `A → B → A → B`를 만듭니다. 이 패턴만으로는 `challenge`까지만
  갑니다. 앱에서 흔한 패턴이라면 `detection.sequence.minExcessTwoStep`을 높이세요.
- **백엔드가 실제로 `.php`를 제공한다면**: `detection.scanning.probePatterns`에서 해당 규칙을 제거하세요.
- **밀리초 정밀도가 없는 시계**: `detection.quantization`을 비활성화하세요.
- **봇이 빠져나간다면**: `historySize`를 늘리거나 `blockThreshold`를 낮추세요.

## 12. 한계

- 사람과 비슷한 분포에서 무작위 대기 시간을 뽑는 봇은 타이밍만으로는 **구별할 수 없습니다**. 이런 봇은
  최대 `challenge`까지 가며, 나머지는 경로, 연속성, 협조 신호가 담당합니다.
- 탐색 패턴 카탈로그는 범용 스캐너를 잡지만, 실제 경로만 요청하는 표적 공격자는 잡지 못합니다.
- 탐지에는 기록이 필요합니다. 통계 탐지기는 `minSamples`(8)개 요청 이후에 작동합니다.
- 중요한 엔드포인트에서는 인증과 비즈니스 한도를 함께 사용하세요.

전체 위협 모델은 [SECURITY.md](../../SECURITY.md)를 참고하세요.

## 13. API 레퍼런스와 JSDoc

모든 공개 및 내부 선언에는 영어 JSDoc이 있습니다. HTML 레퍼런스를 생성하세요.

```bash
npm run docs        # → docs/api/index.html
npm run docs:check  # 문서화되지 않은 export가 있으면 실패
npm run docs:audit  # 문서화되지 않은 선언이나 파일 헤더 누락이 있으면 실패
```

## 14. 자주 묻는 질문

**요청이 느려지나요?** 분석은 크기가 제한된 배열(120개 항목)에 대해 O(기록)입니다. 수 마이크로초에서
수 밀리초가 걸리고, `MemoryStore` 사용 시 네트워크 호출이 없습니다.

**개인정보를 저장하나요?** 경로는 원본 URL이 아니라 해시로 저장됩니다. 상태는 `stateTtlMs` 후에
만료됩니다.

**차단된 클라이언트가 돌아오면?** 다시 두 배의 시간 동안 차단되며, 최대 `maxBlockDurationMs`입니다.

**차단을 해제할 수 있나요?** `await guard.reset(ip)`.

**IPv6에서도 작동하나요?** 네. 한 사용자가 보통 `/64` 전체를 소유하므로 기본적으로 `/64` 단위로
묶습니다.

---

작성자: **Andres Gutierrez Velez** · 라이선스: [MIT](../../LICENSE)
