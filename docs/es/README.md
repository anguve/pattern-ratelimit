# pattern-ratelimit — Documentación oficial

**Idiomas:** [English](../en/README.md) · **Español** · [한국어](../ko/README.md) · [Русский](../ru/README.md) · [中文](../zh/README.md)

> Versión 2.4 · Node.js ≥ 20 · TypeScript · cero dependencias en producción · MIT

---

## Contenido

1. [Qué es](#1-qué-es)
2. [Para qué sirve](#2-para-qué-sirve)
3. [Instalación](#3-instalación)
4. [Inicio rápido](#4-inicio-rápido)
5. [Cómo leer las decisiones](#5-cómo-leer-las-decisiones)
6. [Archivo de configuración: límites por endpoint, IPs y endpoints sin restricción](#6-archivo-de-configuración-límites-por-endpoint-ips-y-endpoints-sin-restricción)
7. [Referencia de opciones](#7-referencia-de-opciones)
8. [Varios servidores: Redis](#8-varios-servidores-redis)
9. [Cómo funciona la detección](#9-cómo-funciona-la-detección)
10. [Recetas](#10-recetas)
11. [Ajuste y falsos positivos](#11-ajuste-y-falsos-positivos)
12. [Límites](#12-límites)
13. [Referencia de la API y JSDoc](#13-referencia-de-la-api-y-jsdoc)
14. [Preguntas frecuentes](#14-preguntas-frecuentes)

---

## 1. Qué es

`pattern-ratelimit` es un **limitador de peticiones y detector de bots para backends en Node.js**. Hace
dos trabajos:

1. **Rate limit clásico:** como máximo _N_ peticiones por ventana y por cliente (ventana deslizante).
   Los clientes que reinciden quedan bloqueados cada vez más tiempo (back-off exponencial).
2. **Detección de comportamiento:** guarda un historial pequeño por cliente y aplica **21 detectores
   estadísticos**. Con ellos descubre máquinas que se hacen pasar por humanos aunque no superen el límite.

Funciona como middleware de Express / Connect / `node:http`, o como una función que puedes llamar desde
cualquier framework (Fastify, NestJS, Koa, Hono, serverless…).

## 2. Para qué sirve

Un limitador clásico solo cuenta peticiones. Los bots pacientes lo saben y se quedan por debajo del límite:

| Lo que hace el bot                                          | Limitador clásico | pattern-ratelimit                          |
| ----------------------------------------------------------- | ----------------- | ------------------------------------------ |
| Una petición cada 5 segundos durante un año                 | pasa              | bloqueado (regularidad, periodicidad)      |
| 5 s → 1 min → 2 min → repetir                               | pasa              | bloqueado (detección de ciclos)            |
| Pausas aleatorias para "parecer humano" (`random(2s, 10s)`) | pasa              | bloqueado (aleatoriedad sintética)         |
| Cron que se salta latidos a propósito                       | pasa              | bloqueado (bloqueo de fase)                |
| Ráfagas de 10 peticiones cada 2 horas                       | pasa              | bloqueado (cadencia de sesiones)           |
| `GET /a → POST /b → GET /a → POST /b…`                      | pasa              | challenge / bloqueado (secuencia repetida) |
| Solo ataca `POST /login` con tiempos humanos                | pasa              | bloqueado (ruta fija)                      |
| 15 IPs, 6 peticiones cada una, todas a `POST /login`        | pasa              | bloqueado (enjambre)                       |
| Prueba `/.env`, `/.git/config`, `/wp-admin`                 | pasa              | bloqueado (sondeo)                         |
| Enumera rutas que devuelven 404                             | pasa              | bloqueado (escaneo de 404)                 |
| Prueba GET, POST, PUT, DELETE y PATCH en cada ruta          | pasa              | bloqueado (manipulación de métodos)        |
| El mismo script en varias IPs (botnet)                      | pasa              | bloqueado (coordinación)                   |

Las personas reales no salen afectadas: en la calibración, **0 de 600 humanos simulados** recibieron un
challenge solo por sus tiempos.

## 3. Instalación

```bash
npm install pattern-ratelimit
# opcional, solo si tienes varios servidores:
npm install ioredis   # o: npm install redis
```

## 4. Inicio rápido

### Express

```ts
import express from 'express';
import { BotGuard, createMiddleware } from 'pattern-ratelimit';

const guard = new BotGuard({
  rateLimit: { windowMs: 60_000, maxRequests: 100 },
});

const app = express();
app.set('trust proxy', 1);
app.use(createMiddleware(guard, { trustedProxyCount: 1 })); // 1 = un proxy inverso delante
app.get('/', (req, res) => res.send('hola'));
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

### Cualquier framework (llamada manual)

```ts
const decision = await guard.check(ipCliente, { route: `${method} ${path}` });

if (decision.action === 'block') {
  reply
    .status(429)
    .header('Retry-After', Math.ceil((decision.retryAfterMs ?? 0) / 1000))
    .send();
} else if (decision.action === 'challenge') {
  // mostrar un CAPTCHA, pedir 2FA, frenar al cliente…
}
// después de responder, reporta el status (activa la detección de escaneos 404):
await guard.recordResponse(ipCliente, `${method} ${path}`, statusCode);
```

Pasa `route` como `MÉTODO /ruta` **sin** el query string, y normaliza los ids (`/users/:id`). Varios
detectores dependen de las rutas: secuencias, ruta fija, escaneo y manipulación de métodos.

## 5. Cómo leer las decisiones

`check()` devuelve un `Decision`:

| Campo          | Significado                                           |
| -------------- | ----------------------------------------------------- |
| `action`       | `allow`, `challenge` o `block`                        |
| `reason`       | Por qué (tabla abajo)                                 |
| `score`        | Probabilidad de bot en `[0, 1]`                       |
| `key`          | Clave del cliente (IPv4, o IPv6 agrupada por `/64`)   |
| `limit`        | `maxRequests` configurado                             |
| `remaining`    | Peticiones que quedan en la ventana actual            |
| `resetAt`      | Cuándo se reinicia la ventana (epoch ms)              |
| `retryAfterMs` | Tiempo de bloqueo restante, en bloqueos               |
| `rule`         | Nombre de la regla de endpoint que se aplicó, si hubo |
| `analysis`     | Puntaje y métricas de cada señal (para logs y ajuste) |

| `reason`             | `action`    | Cuándo                                                                            |
| -------------------- | ----------- | --------------------------------------------------------------------------------- |
| `ok`                 | `allow`     | Parece humano                                                                     |
| `allowlisted`        | `allow`     | IP / CIDR / clave en la lista blanca                                              |
| `exempt-route`       | `allow`     | Endpoint en `exemptRoutes`                                                        |
| `suspicious-pattern` | `challenge` | Score ≥ `challengeThreshold` (0.6)                                                |
| `rate-limit`         | `block`     | Demasiadas peticiones en la ventana                                               |
| `route-rate-limit`   | `block`     | Se excedió el límite de un endpoint (`routeLimits`); solo se bloquea ese endpoint |
| `bot-pattern`        | `block`     | Score ≥ `blockThreshold` (0.85)                                                   |
| `coordinated-attack` | `block`     | Mismo patrón/ruta/secuencia compartido por varias IPs                             |
| `scanning`           | `block`     | Sondeo de vulnerabilidades, escaneo 404 o manipulación de métodos                 |
| `blocked`            | `block`     | Sigue cumpliendo un bloqueo anterior                                              |

Los bloqueos duran `blockDurationMs · 2^(strikes − 1)`, con un máximo de `maxBlockDurationMs`. Las faltas
se olvidan tras `strikeDecayMs` de buen comportamiento.

El middleware envía los headers IETF `RateLimit-Limit`, `RateLimit-Remaining` y `RateLimit-Reset`, y
`Retry-After` en los bloqueos. A los bloqueos responde con un `429 {"error":"Too Many Requests"}`
genérico: el score y el motivo **nunca** se envían al cliente. Por defecto los challenges continúan
hacia tu handler, y `req.botGuard` contiene la decisión.

## 6. Archivo de configuración: límites por endpoint, IPs y endpoints sin restricción

Crea `ratelimit.config.json` (parte de `ratelimit.config.example.json`):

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

const config = loadConfigFile(); // ruta como argumento → $RATELIMIT_CONFIG → ./ratelimit.config.json
const guard = new BotGuard({ ...config.guard });
app.use(createMiddleware(guard, config.middleware));
```

### `allowlist`: clientes sin restricción

| Entrada              | Coincide con                                    |
| -------------------- | ----------------------------------------------- |
| `203.0.113.7`, `::1` | Esa dirección                                   |
| `10.0.0.0/8`         | Todas las IPv4 del rango                        |
| `2001:db8::/32`      | Todas las IPv6 del rango                        |
| `service:billing`    | Esa clave exacta (con un `keyGenerator` propio) |

### `exemptRoutes`: endpoints sin restricción

Formato: `[MÉTODO ]/ruta`.

| Patrón                 | Coincide con                                                        |
| ---------------------- | ------------------------------------------------------------------- |
| `GET /health`          | solo `GET /health` (también `GET /health?full=1`)                   |
| `/health`              | `/health` con cualquier método                                      |
| `* /webhooks/*`        | `/webhooks/stripe`, `/webhooks/github` (un segmento)                |
| `/static/**`           | `/static/css/site.css`, `/static/js/a/b.js` (cualquier profundidad) |
| `re:^/public/v[0-9]+/` | expresión regular sobre la ruta                                     |

Las peticiones de la lista blanca y de los endpoints exentos **no se limitan ni se registran**. El archivo
se valida al arrancar y **las claves desconocidas son un error**, así que un error de tipeo como
`"alowlist"` nunca desactiva una protección sin avisar. El JSON Schema da autocompletado y validación
en VS Code.

> ⚠️ Los endpoints exentos **no tienen ningún límite**. Exenta solo rutas baratas como health checks,
> archivos estáticos y webhooks firmados. Nunca exentes login, búsqueda ni checkout.

Las mismas listas se pueden pasar en código, con `new BotGuard({ allowlist: [...], exemptRoutes: [...] })`,
o con tu propia `ExemptionPolicy` (por ejemplo, una que lea de base de datos).

### `routeLimits`: un límite distinto para cada endpoint

El `rateLimit` global se aplica a todas las peticiones de un cliente. `routeLimits` agrega **límites
independientes por endpoint**: por ejemplo, login a 6 por minuto, búsqueda a 30 por minuto y la API a 60
por minuto.

| Campo              | Obligatorio | Descripción                                                                                        |
| ------------------ | ----------- | -------------------------------------------------------------------------------------------------- |
| `route`            | sí          | Patrón o lista de patrones (misma sintaxis que `exemptRoutes`)                                     |
| `maxRequests`      | sí          | Peticiones permitidas por `window`                                                                 |
| `window`           | sí          | Duración de la ventana (`"30s"`, `"1m"`, `"1h"`…)                                                  |
| `name`             | no          | Nombre estable; los contadores sobreviven a reinicios y reordenamientos. Por defecto: los patrones |
| `blockDuration`    | no          | Primer bloqueo al excederlo. Por defecto: `blockDurationMs` global                                 |
| `maxBlockDuration` | no          | Tope del back-off exponencial. Por defecto: `maxBlockDurationMs` global                            |
| `strikeDecay`      | no          | Tiempo sin incidentes que olvida las faltas. Por defecto: `strikeDecayMs` global                   |
| `detection`        | no          | `false` = solo límite de volumen, sin detección de bots en esos endpoints                          |

- **Gana la primera regla que coincide.** Pon las reglas específicas (`POST /login`) antes de las amplias
  (`/api/**`).
- Exceder el límite de un endpoint **bloquea solo ese endpoint** (motivo `route-rate-limit`): el resto del
  sitio sigue funcionando. Si reincide, el bloqueo se duplica, igual que el límite global.
- El límite global se sigue aplicando, así que un cliente nunca supera `rateLimit.maxRequests` en total.
- `decision.limit` y `decision.remaining` (y los headers `RateLimit-*`) se refieren a la regla del
  endpoint, y `decision.rule` contiene su nombre.

Las mismas reglas funcionan en código:

```ts
new BotGuard({
  rateLimit: { maxRequests: 300, windowMs: '1m' },
  routeLimits: [
    { name: 'login', route: 'POST /login', maxRequests: 6, window: '1m', blockDuration: '5m' },
    { name: 'api', route: '/api/**', maxRequests: 60, window: '1m' },
  ],
});
```

### Duraciones

Toda duración, en el archivo o en código, acepta **milisegundos** (`60000`) o un **texto legible**:
`"500ms"`, `"30s"`, `"1m"`, `"1h30m"`, `"12h"`, `"7d"`, `"2w"`. Aplica a `rateLimit.*Ms`, `stateTtlMs` y
todas las duraciones de `routeLimits`. También se exporta `parseDuration('1h30m')`.

## 7. Referencia de opciones

### `new BotGuard(opciones)`

| Opción            | Por defecto                 | Descripción                                                     |
| ----------------- | --------------------------- | --------------------------------------------------------------- |
| `store`           | `MemoryStore`               | Dónde vive el estado (`MemoryStore`, `RedisStore` o uno propio) |
| `rateLimit`       | ver abajo                   | Límite de volumen                                               |
| `detection`       | ver abajo                   | Umbrales, pesos y parámetros de los detectores                  |
| `allowlist`       | `[]`                        | IPs, rangos CIDR o claves sin restricción                       |
| `exemptRoutes`    | `[]`                        | Patrones de endpoints sin restricción                           |
| `routeLimits`     | `[]`                        | Límites por endpoint (ver sección 6)                            |
| `exemptions`      | política de listas          | `ExemptionPolicy` propia (reemplaza ambas listas)               |
| `fingerprints`    | `MemoryFingerprintRegistry` | Registro compartido para ataques desde varias IPs, o `false`    |
| `detectors`       | los 21 incluidos            | Reemplazar o extender los `SignalDetector`                      |
| `fusion`          | `NoisyOrFusion`             | Cómo se combinan las señales                                    |
| `blockPolicy`     | `ExponentialBackoffPolicy`  | Cuánto duran los bloqueos                                       |
| `routeClassifier` | catálogo de sondeos         | Decide qué rutas son sondeos de vulnerabilidades                |
| `ipv6SubnetBits`  | `64`                        | Prefijo de agrupación IPv6                                      |
| `stateTtlMs`      | 7 días                      | Cuánto se recuerda a un cliente inactivo                        |
| `now`             | `Date.now`                  | Reloj (tests)                                                   |
| `onDecision`      | —                           | Callback para cada decisión (logs, métricas)                    |

**`rateLimit`:** `windowMs` 60 000 · `maxRequests` 100 · `blockDurationMs` 60 000 ·
`maxBlockDurationMs` 86 400 000 · `strikeDecayMs` 86 400 000.

**`detection` (lo más usado):** `enabled` true · `historySize` 120 · `minSamples` 8 ·
`challengeThreshold` 0.6 · `blockThreshold` 0.85 · `weights.<señal>` · y una sección por detector
(`sequence`, `routeFocus`, `routeSwarm`, `scanning`, `methods`, `quantization`, `sessions`…). Cada campo
está documentado en `DetectionConfig` (ver la [referencia de la API](#13-referencia-de-la-api-y-jsdoc)).

Métodos: `check(identificador, { route })`, `recordResponse(identificador, ruta, status)`,
`analyze(identificador)`, `inspect(identificador)`, `reset(identificador)`, `resolveKey(identificador)`.

### `createMiddleware(guard, opciones)`

| Opción              | Por defecto | Descripción                                                         |
| ------------------- | ----------- | ------------------------------------------------------------------- |
| `trustedProxyCount` | `0`         | Proxies delante de ti. Con `0` se ignora `X-Forwarded-For`          |
| `trackRoutes`       | `true`      | Reporta `MÉTODO /ruta`, o una función que la normaliza              |
| `trackResponses`    | `true`      | Reporta el status final (detección de escaneos 404)                 |
| `keyGenerator`      | IP          | Clave propia (API key, id de usuario…)                              |
| `standardHeaders`   | `true`      | Envía los headers `RateLimit-*`                                     |
| `statusCode`        | `429`       | Status de los bloqueos                                              |
| `onBlocked`         | —           | Respuesta de bloqueo propia                                         |
| `onChallenge`       | —           | Manejo del challenge (por ejemplo, redirigir a un CAPTCHA)          |
| `failOpen`          | `true`      | Si el store falla, dejar pasar el tráfico (`false`: pasar el error) |
| `onError`           | —           | Recibe los errores internos                                         |

## 8. Varios servidores: Redis

Con más de una instancia, comparte el estado y las huellas mediante Redis:

```ts
import Redis from 'ioredis';
import { BotGuard, RedisStore, RedisFingerprintRegistry, fromIoRedis } from 'pattern-ratelimit';

const adapter = fromIoRedis(new Redis(process.env.REDIS_URL));
const guard = new BotGuard({
  store: new RedisStore({ adapter, prefix: 'prl:' }),
  fingerprints: new RedisFingerprintRegistry({ adapter }),
});
```

Usa `fromNodeRedis(client)` con el paquete `redis`. Los datos leídos de Redis tienen tamaño limitado y
se validan contra un esquema. Si Redis cae, el middleware deja pasar el tráfico por defecto (`failOpen`).

## 9. Cómo funciona la detección

Cada cliente tiene un historial acotado: los últimos 120 timestamps, las horas activas, las sesiones,
las rutas hasheadas, los métodos y los status de respuesta. La memoria por cliente es constante. En cada
petición, cada uno de los 21 detectores produce un puntaje en `[0, 1]`:

| Familia            | Detectores                                                                                                                                                                       | Detecta                                      |
| ------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| **Tiempos**        | `regularity` (CV), `entropy` (Shannon), `periodicity` (ciclos), `autocorrelation`, `sampleEntropy`, `complexity` (Lempel–Ziv), `predictability` (Markov), `phaseLock` (Rayleigh) | Intervalos fijos, ciclos, crons              |
| **Anti-evasión**   | `quantization` (`sleep(randint())`), `syntheticRandomness` (Kolmogorov–Smirnov + memoria)                                                                                        | Bots que fingen aleatoriedad                 |
| **Comportamiento** | `continuity` (24/7), `sessionCadence`, `sessionUniformity`, `navigation`, `sequence`, `coordination`, `routeFocus`, `routeSwarm`                                                 | Ráfagas, guiones, bucles, botnets, enjambres |
| **Reconocimiento** | `probing` (`/.env`, `/wp-admin`…), `notFound` (cota de Wilson sobre los 404), `methodTampering`                                                                                  | Escáneres, enumeración de rutas y de métodos |

Los puntajes se combinan con un **noisy-OR** ponderado, así que basta una señal fuerte. Los detectores
estadísticos además se escalan por una confianza según el tamaño de la muestra, de modo que unas pocas
peticiones nunca bloquean a nadie:

```
score = 1 − (1 − P_estadístico · (1 − e^(−n/12))) · (1 − P_inmediato)
```

Los detectores de reconocimiento son _inmediatos_: una petición a `/.env` cuenta desde la primera.

**La misma petición con distintos métodos.** Cada ruta también se analiza **sin su método**, así que
alternar `POST /login`, `PUT /login` y `PATCH /login` no evade la detección de ruta fija, enjambres ni
secuencias.

Las **protecciones para muestras pequeñas** (corrección de Bonferroni, cotas de Wilson, mínimo de
coincidencias) son las que evitan marcar a usuarios reales con historiales cortos.

## 10. Recetas

**Proteger el login contra credential stuffing**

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

**Detrás de Cloudflare o un balanceador**: pon en `trustedProxyCount` el número exacto de proxies. Nunca
confíes en un `X-Forwarded-For` que venga de internet.

**Usar la API key como clave en vez de la IP**

```ts
createMiddleware(guard, { keyGenerator: (req) => req.headers['x-api-key'] as string | undefined });
```

**Normalizar rutas dinámicas** (evita falsos "escaneos 404" y mantiene las secuencias con sentido)

```ts
createMiddleware(guard, { trackRoutes: (req) => `${req.method} ${req.route?.path ?? req.path}` });
```

**Logs y métricas**

```ts
new BotGuard({
  onDecision: (d) => d.action !== 'allow' && logger.warn({ key: d.key, reason: d.reason, score: d.score }),
});
```

**Detector propio**

```ts
import { createDefaultDetectors, type SignalDetector } from 'pattern-ratelimit';

const nightOwl: SignalDetector = {
  name: 'nightOwl',
  weight: 0.5,
  evaluate: (features) => ({ score: features.activeHours.length > 20 ? 1 : 0 }),
};
new BotGuard({ detectors: [...createDefaultDetectors(), nightOwl] });
```

## 11. Ajuste y falsos positivos

- **Revisa `decision.analysis.signals`** para ver qué detector se activó, y baja su peso
  (`detection.weights.<nombre>`) o ajusta su sección.
- **Monitores y health checks** son periódicos por naturaleza: pon sus IPs en la lista blanca o exenta
  sus endpoints.
- **Endpoints de polling** (notificaciones, dashboards): agrégalos a `detection.routeFocus.ignoreRoutes`.
- **Personas que van y vuelven entre una lista y un detalle** generan `A → B → A → B`. Eso solo da un
  `challenge`. Sube `detection.sequence.minExcessTwoStep` si ese patrón es común en tu app.
- **Tu backend sí sirve `.php`**: quita esa regla de `detection.scanning.probePatterns`.
- **Reloj sin milisegundos**: desactiva `detection.quantization`.
- **Se te escapan bots**: sube `historySize` o baja `blockThreshold`.

## 12. Límites

- Un bot que saca pausas aleatorias de una distribución parecida a la humana **no se puede** distinguir
  solo por los tiempos. Como mucho recibe `challenge`, y el resto lo cubren las señales de rutas,
  continuidad y coordinación.
- El catálogo de sondeos atrapa escáneres automáticos, no a atacantes dirigidos que solo piden rutas
  reales.
- La detección necesita historial: los detectores estadísticos empiezan tras `minSamples` (8) peticiones.
- Combínala con autenticación y límites de negocio en los endpoints críticos.

Consulta [SECURITY.md](../../SECURITY.md) para el modelo de amenazas completo.

## 13. Referencia de la API y JSDoc

Cada declaración, pública o interna, tiene JSDoc en inglés. Genera la referencia HTML:

```bash
npm run docs        # → docs/api/index.html
npm run docs:check  # falla si algún símbolo exportado no está documentado
npm run docs:audit  # falla si falta alguna declaración documentada o la cabecera de un archivo
```

## 14. Preguntas frecuentes

**¿Hace más lentas las peticiones?** El análisis es O(historial) sobre arreglos acotados (120 entradas).
Tarda de microsegundos a pocos milisegundos y no hace llamadas de red con `MemoryStore`.

**¿Guarda datos personales?** Las rutas se guardan como hash, nunca como URL original. El estado expira
tras `stateTtlMs`.

**¿Qué pasa cuando vuelve un cliente bloqueado?** Se bloquea de nuevo por el doble de tiempo, hasta
`maxBlockDurationMs`.

**¿Puedo desbloquear a alguien?** `await guard.reset(ip)`.

**¿Funciona con IPv6?** Sí. Por defecto las direcciones se agrupan por `/64`, porque un usuario suele
tener un `/64` completo.

---

Autor: **Andres Gutierrez Velez** · Licencia: [MIT](../../LICENSE)
