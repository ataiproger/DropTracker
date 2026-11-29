# DropTracker

Бесплатный трекер Shopify-конкурентов: бестселлеры, новые товары, изменения цен и оценка выручки.
Веб-дашборд и Telegram-бот с алертами. Работает на бесплатных тарифах: Supabase, Vercel и GitHub Actions.

## Как это работает

- **Скрейпер** (`packages/scraper`) запускается в GitHub Actions каждые 6 часов и для каждого магазина читает открытые эндпоинты Shopify:
  - `/meta.json` — название, валюта, страна;
  - `/products.json` — каталог, цены, варианты, наличие;
  - `/collections/all?sort_by=best-selling` — рейтинг бестселлеров;
  - `/cart/add.js` с огромным количеством — остаток варианта (только для топ-N бестселлеров);
  - HTML главной — тема, приложения, рекламные пиксели.
- **Продажи** = уменьшение остатка между двумя проверками (пополнения склада игнорируются), **выручка** = продажи x цена. Это оценка: если магазин скрывает остатки, видны только рейтинг, новинки и цены.
- Снимки вариантов пишутся в базу только при изменении, поэтому 500 МБ Supabase хватает надолго.
- После каждой проверки бот присылает алерты: новый товар, вход в топ-10, изменение цены, скачок продаж, снятие с продажи.

```
apps/web           Next.js дашборд + webhook бота (/api/telegram)
packages/db        схема Drizzle, общие запросы, SQL-миграция в drizzle/
packages/scraper   сбор данных, расчёт метрик, CLI
.github/workflows  scrape.yml (cron) и ci.yml (тесты)
```

## Локальный запуск

Нужен Node.js 20+.

```bash
npm install
cp .env.example .env            # заполни DATABASE_URL
npm run db:push                 # создать таблицы
npm run inspect -- store.com    # проверить магазин без базы
npm run add-store -- store.com  # добавить магазин и сделать первый снимок
npm run scrape                  # обойти все магазины (это и делает cron)
npm run dev                     # дашборд на http://localhost:3000
npm test                        # тесты (встроенный Postgres, сеть не нужна)
```

Посмотреть дашборд без Supabase и реальных магазинов можно на демо-данных:

```bash
npx pglite-server --port=54329 --max-connections=10     # в отдельном терминале
# в .env: DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54329/postgres и DB_POOL_MAX=1
npm run seed-demo
npm run dev
```

## Деплой за $0

### 1. Supabase (база)
1. Создай проект на [supabase.com](https://supabase.com) (Free).
2. Project Settings -> Database -> Connection string -> **Transaction pooler** (порт 6543). Это `DATABASE_URL`.
3. Создай таблицы: `npm run db:push` локально, либо вставь [packages/db/drizzle/0000_init.sql](packages/db/drizzle/0000_init.sql) в SQL Editor.

### 2. Telegram-бот
1. В [@BotFather](https://t.me/BotFather) выполни `/newbot` и получи `TELEGRAM_BOT_TOKEN`.
2. Узнай свой chat id у [@userinfobot](https://t.me/userinfobot) и укажи его в `TELEGRAM_ALLOWED_IDS` (можно несколько через запятую). Бот отвечает только этим id.
3. Придумай случайную строку для `TELEGRAM_WEBHOOK_SECRET`.

### 3. GitHub (cron-скрейпер)
1. Создай репозиторий и запушь код.
2. Settings -> Secrets and variables -> Actions -> добавь секреты `DATABASE_URL`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_IDS`.
3. Actions -> scrape -> Run workflow, чтобы запустить первый сбор вручную.

Лимиты: в публичном репозитории минуты Actions бесплатны без ограничений (секреты и данные остаются закрытыми, в репозитории только код). В приватном доступно 2000 минут в месяц, а один магазин занимает около 1–2 минут на проверку. Для приватного репозитория с 10+ магазинами поставь в `scrape.yml` расписание `0 */12 * * *` или уменьши `INVENTORY_TOP_N`.

### 4. Vercel (дашборд и бот)
1. На [vercel.com](https://vercel.com) импортируй репозиторий, **Root Directory = `apps/web`** (фреймворк Next.js определится сам).
2. Environment Variables: `DATABASE_URL`, `DASHBOARD_PASSWORD`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_ALLOWED_IDS`, `TELEGRAM_WEBHOOK_SECRET`, `PUBLIC_URL` (адрес сайта на Vercel).
3. Необязательно: чтобы кнопка «Обновить сейчас» и команда `/add` сразу запускали сбор, создай [fine-grained token](https://github.com/settings/personal-access-tokens) с правом **Actions: Read and write** на этот репозиторий и добавь `GH_DISPATCH_TOKEN` и `GH_REPO=username/repo`.
4. После деплоя пропиши в `.env` `PUBLIC_URL`, `TELEGRAM_BOT_TOKEN` и `TELEGRAM_WEBHOOK_SECRET`, затем выполни `npm run bot:webhook`. Скрипт подключит webhook и меню команд.
5. Открой сайт: браузер спросит логин (любой) и пароль (`DASHBOARD_PASSWORD`). В боте отправь `/start`.

Supabase Free ставит проект на паузу после 7 дней без активности, но cron обращается к базе каждые 6 часов, так что пауза не наступит.

## Команды бота

| Команда | Что делает |
| --- | --- |
| `/list` | магазины, выручка и продажи за 7 и 30 дней |
| `/add store.com` | начать отслеживать магазин |
| `/top store.com` | бестселлеры и топ продаж за 7 дней |
| `/report` | события за последние 24 часа |
| `/remove store.com` | перестать отслеживать |

## Ограничения

- Shopify ограничивает частоту запросов (429). Скрейпер делает паузу `REQUEST_DELAY_MS` между запросами, а при жёстком лимите на IP прерывает прогон и повторяет при следующем запуске. VPN-адреса часто попадают под лимит сразу.
- Выручка — это оценка снизу: заказы, проданные из пополненного между проверками склада, не учитываются.
- Трафика и источников посетителей, как у SimilarWeb, здесь нет: эти данные не публичны.
