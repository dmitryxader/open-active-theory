# WEBCRAFT — бесплатное размещение

## Текущая схема: Cloudflare Workers + D1

Текущая бесплатная схема — Cloudflare Worker `webcraft` и D1 database `webcraft-content`. Публичный адрес: **https://webcraft.webcraft-digital.workers.dev**. Worker развёрнут через Cloudflare API; его binding к D1 подтверждён чтением настроек аккаунта. Платный Workers Paid, Containers и R2 не подключались.

### Компоненты

- **Worker `webcraft`** — API, CMS-маршруты, админ-панель, локальный поиск и WebSocket-обработчик.
- **D1 `webcraft-content`** — содержимое WEBCRAFT, настройки доступа и загружаемые изображения. Таблицы: `site_content`, `admin_config`, `uploads`, `leads` (обращения с формы сайта).
- **Статические файлы** — публичная папка репозитория раздаётся через jsDelivr с привязкой к конкретному Git-коммиту. Поэтому обновление сайта требует обновить SHA в `worker/index.js` и повторно загрузить Worker. Репозиторий и статические файлы публичны.
- **Бесплатный адрес workers.dev** — отдельный домен покупать не нужно.

### Форма заявок

- Публичная форма: `/request/`; заявки сохраняются в D1 и доступны в `/admin/` после авторизации в разделе «Заявки с сайта».
- В админке отображаются последние 100 обращений. Лимит отправки — 3 заявки с одного IP за 10 минут на экземпляр Worker.
- Перед приёмом реальных персональных данных для российского рынка нужно отдельно проверить требования к месту хранения и обработке данных: текущая D1-база обслуживается в регионе WAW (Варшава). Эта бесплатная схема не подтверждена как соответствующая всем требованиям локализации.

## Ограничения текущей схемы

- Загрузка одного изображения ограничена **1,2 МБ**; изображения хранятся в D1 в Base64. Для больших медиабиблиотек потребуется R2 или другой объектный storage, но R2 пока не включён.
- WebSocket-комнаты и поисковые сессии находятся в памяти Worker и не являются долговременным хранилищем. При перезапуске изолята или распределении запросов между изолятами синхронизация может прерваться. Это не эквивалент отдельному Durable Object.
- Поиск по портфолио — локальный подбор по ключевым словам, не внешний AI.
- Статические файлы зависят от доступности jsDelivr и публичного GitHub-репозитория.
- Админ-токен создан генератором SQLite и хранится в закрытой таблице `admin_config` базы D1. Не добавляйте его в GitHub, код сайта или публичные сообщения. При необходимости его можно заменить новым случайным значением в этой таблице.
- Worker v22 опубликован на 100% трафика; корневой адрес перенаправляется на `/index.html`. Исправлен bootstrap-модулей: загрузка идёт через same-origin Worker с обработкой ошибки и тайм-аутом. Страница `unsupported.html` обслуживается непосредственно Worker и объясняет, что делать при отсутствии WebGL 2.0. На главной добавлена краткая подсказка по прокрутке, монограмме и карточкам проектов. Расчёт высоты сцен теперь выполняется последовательно, чтобы избежать гонки при вычислении общего диапазона прокрутки. Исправлен тайм-аут загрузчика; добавлены форма заявки и список обращений в админке. При этом визуальная приёмка всех сцен WebGL на реальном Android, сквозной тест отправки формы и проверка админ-сохранения ещё не завершены. Успешная публикация Worker сама по себе не доказывает полную приёмку сайта.

### Проверка

- Главная: [https://webcraft.webcraft-digital.workers.dev/](https://webcraft.webcraft-digital.workers.dev/)
- Админ-панель: [https://webcraft.webcraft-digital.workers.dev/admin/](https://webcraft.webcraft-digital.workers.dev/admin/)
- Форма: [https://webcraft.webcraft-digital.workers.dev/request/](https://webcraft.webcraft-digital.workers.dev/request/)
- Health: [https://webcraft.webcraft-digital.workers.dev/__health](https://webcraft.webcraft-digital.workers.dev/__health)
- Контент API: [https://webcraft.webcraft-digital.workers.dev/remote/cms/projects-dev.json](https://webcraft.webcraft-digital.workers.dev/remote/cms/projects-dev.json)

Конфигурация D1 и Workers CLI хранится в [wrangler.toml](../wrangler.toml), код среды выполнения — [worker/index.js](../worker/index.js). Схема таблиц для новой базы сохранена в [migrations/0001_init.sql](../migrations/0001_init.sql); применяйте её командой `npx wrangler d1 migrations apply webcraft-content --remote`. Текущая рабочая база уже содержит необходимые таблицы.

---

## Альтернативный вариант: Render Free + Cloudflare D1/KV

Ниже оставлена альтернативная схема для запуска исходного Node.js HTTP/WebSocket-сервера. Она не используется текущим публичным Worker-деплоем. Render Free засыпает после 15 минут простоя и имеет ограничения по ресурсам и исходящему трафику. Подробные инструкции приведены для случая, если понадобится именно Node.js-версия.

The Node.js/Docker deployment remains an optional alternative. The current public deployment uses Cloudflare Workers + D1; a static-only host without a Worker would not provide the admin API, dynamic CMS routes, uploads or room synchronization.

## Render Free — альтернативный вариант (не используется текущим деплоем)

Для запуска без платного тарифа подготовлен `render.yaml`. Он разворачивает существующий Node.js/Docker-сервер на Render Free, а постоянные данные хранит отдельно в уже созданных Cloudflare D1 и Workers KV. R2, Containers и Workers Paid не используются.

### Что уже подготовлено

- Cloudflare D1 database `webcraft-content`: таблица `site_content` уже содержит WEBCRAFT, 14 концептов и 6 услуг.
- Cloudflare KV namespace `WEBCRAFT_UPLOADS`: используется для постоянного хранения загружаемых изображений.
- `scripts/server.mjs`: умеет читать/сохранять контент через D1 и загружать/отдавать файлы через KV; локальный режим для разработки сохранён.
- `render.yaml`: бесплатный Docker web service, регион Frankfurt, health check и обязательное требование удалённого хранилища.

### Запуск

1. В Render выберите **New → Blueprint** и подключите репозиторий `dmitryxader/open-active-theory`.
2. Выберите ветку `feat/20261207/webcraft-brand-adaptation`. Render прочитает `render.yaml` и предложит создать сервис `webcraft` на плане **Free**.
3. В Cloudflare откройте **My Profile → API Tokens → Create Custom Token**. Создайте токен только с правами **Account D1 Edit** и **Account Workers KV Storage Edit**, ограничив Account Resources этим аккаунтом. Права Zone и глобальный доступ не нужны.
4. При создании Render-сервиса задайте секрет `CLOUDFLARE_API_TOKEN` — созданный ограниченный API-токен Cloudflare. Render сам сгенерирует `WEBCRAFT_ADMIN_TOKEN` как случайный секрет.
5. Запустите деплой. После успешного запуска откройте URL `*.onrender.com` и проверьте `/__health`. В ответе должны быть `content: cloudflare-d1` и `uploads: cloudflare-kv`.
6. Админ-панель доступна по адресу `/admin/`.

Не добавляйте Cloudflare API token в GitHub, исходники, `.env.example` или публичные комментарии. Он должен храниться только в секретах Render.

### Реальные ограничения бесплатного тарифа

- Render Free не требует привязки банковской карты. В новом бесплатном Hobby workspace включено 750 часов экземпляра и **5 GB исходящего трафика в месяц на весь workspace**; бесплатный web service имеет 512 MB RAM и ограниченный CPU. Сервис засыпает после 15 минут без HTTP-запросов и входящих WebSocket-сообщений; пробуждение занимает примерно минуту. Render может перезапустить бесплатный экземпляр в любой момент.
- Важно: ответы сайта браузерам, WebSocket-ответы и обращения сервера к внешним API учитываются в исходящем трафике Render. При превышении 5 GB и отсутствии платёжного метода Render приостанавливает сервисы до начала следующего месяца; если добавить карту, сверхлимитный трафик тарифицируется по $0,15/GB. **Не добавляйте карту и не переходите на платный план.**
- У бесплатного Render нет постоянного диска. Контент хранится в Cloudflare D1, загруженные изображения — в Cloudflare KV; локальная файловая система контейнера используется только как временная.
- Render прямо не рекомендует Free для production. Это бесплатный публичный запуск/предпросмотр с задержкой первого запроса после простоя, а не гарантия круглосуточной доступности. При остановке или перезапуске временные assistant-сессии и активные WebSocket-подключения прерываются; постоянный контент и загруженные файлы сохраняются в D1/KV.
- Бесплатные лимиты Cloudflare: KV — 1 GB хранения, 100 000 чтений, 1 000 записей/удалений и 1 000 list-запросов в сутки; размер одного значения — до 25 MiB. D1 — 500 MB на базу, 5 GB суммарно на аккаунт, 5 млн строк чтения и 100 000 строк записи в сутки. При превышении бесплатных лимитов операции Cloudflare завершаются ошибкой до сброса квоты; данные не удаляются.
- В проекте не подключаются платные сервисы и не создаётся платная инфраструктура. Не переводите Render или Cloudflare на платный план ради этого запуска.

Официальные ограничения: [Render Free](https://render.com/docs/free), [Render outbound bandwidth](https://render.com/docs/outbound-bandwidth), [Render Hobby plan](https://render.com/docs/new-workspace-plans), [Cloudflare KV pricing](https://developers.cloudflare.com/kv/platform/pricing/), [Cloudflare KV limits](https://developers.cloudflare.com/kv/platform/limits/), [Cloudflare D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [Cloudflare D1 limits](https://developers.cloudflare.com/d1/platform/limits/).

### Если не подключать GitHub к Render

Репозиторий публичный, поэтому можно создать сервис через **New → Web Service → Public Git Repository**, вставив URL `https://github.com/dmitryxader/open-active-theory`. В этом режиме Render не включает auto-deploy: после новых коммитов нужно вручную запускать redeploy. Укажите ветку `feat/20261207/webcraft-brand-adaptation`, Docker runtime, регион Frankfurt, план Free, Dockerfile `./Dockerfile`, health check `/__health`. Затем добавьте те же переменные окружения, что перечислены в `render.yaml`. Если нужен автоматический деплой Blueprint, подключите GitHub-аккаунт к Render и выберите **New → Blueprint**.

## Requirements

- Docker Engine with Docker Compose plugin.
- A host with persistent disk storage.
- A reverse proxy or hosting ingress that terminates HTTPS and forwards WebSocket upgrades.
- A strong admin token (at least 32 random characters).

## Start

Generate a 256-bit token on the host:

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Create a `.env` file in the repository root and paste the generated value. Do not commit it:

```dotenv
WEBCRAFT_ADMIN_TOKEN=paste-the-generated-64-character-hex-token-here
```

Build and start:

```bash
docker compose up -d --build
docker compose logs -f webcraft
```

The service listens on port 4199. Check `/__health` and open `/admin/` after configuring HTTPS at the reverse proxy.

## Persistent data

The named Docker volume `webcraft-data` is mounted at `/var/lib/webcraft`. It stores:

- `site-content.json` — content edited in the admin panel.
- `uploads/` — uploaded project covers and logos.

Do not remove this volume when updating the container. The generated website files are rebuilt into the image; admin content and uploads remain in the persistent volume.

Create a full backup (content JSON plus uploaded images) from the directory containing `docker-compose.yml`:

```bash
docker run --rm -v webcraft-data:/data:ro -v "$PWD:/backup" alpine:3.20 \
  tar -czf /backup/webcraft-data-backup.tar.gz -C /data .
```

Restore only after stopping the service and confirming that the target volume contains no data you need to keep:

```bash
docker compose down
docker run --rm -v webcraft-data:/data -v "$PWD:/backup" alpine:3.20 \
  sh -c 'tar -xzf /backup/webcraft-data-backup.tar.gz -C /data'
docker compose up -d
```

Do not use `docker compose down -v` for routine updates: the `-v` flag removes the persistent data volume.

## Admin panel

Open `/admin/` over HTTPS and enter the value of `WEBCRAFT_ADMIN_TOKEN`. The token is not the GitHub password. Never put it in frontend source code, Git commits, screenshots or public issue comments.

## Reverse proxy

An example Caddy configuration is in `deploy/Caddyfile.example`. Replace `your-domain.example` with a domain whose DNS A/AAAA record points to the VM's public IP.

On Ubuntu, install Caddy from its official repository:

```bash
sudo apt install -y debian-keyring debian-archive-keyring apt-transport-https curl
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/gpg.key' | sudo gpg --dearmor -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
curl -1sLf 'https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt' | sudo tee /etc/apt/sources.list.d/caddy-stable.list
sudo apt update
sudo apt install -y caddy
sudo cp deploy/Caddyfile.example /etc/caddy/Caddyfile
sudo nano /etc/caddy/Caddyfile
sudo systemctl reload caddy
```

Allow inbound TCP ports 80 and 443 in both the VM firewall and the cloud provider's network security rules. Caddy obtains and renews HTTPS certificates and proxies WebSocket upgrades automatically. The Compose file binds port 4199 to localhost only; do not expose it directly to the public internet.

## Updates

After pulling a reviewed commit:

```bash
docker compose up -d --build
```

The persistent volume is retained across container rebuilds. Verify the homepage, `/admin/`, project details, contact links, uploads and WebSocket-dependent features after each update.

## Hosting costs and Cloudflare

This repository is a Node.js HTTP/WebSocket server with a writable persistent filesystem. Cloudflare Pages static hosting alone cannot run the admin API, upload storage or WebSocket room service.

The connected Cloudflare account was checked during project work. Its Containers API returned an explicit requirement for the Workers Paid plan. Therefore Cloudflare Containers is not a verified free deployment route for this project, and no paid resource was created. Do not switch on a paid plan without reviewing current pricing and approving the recurring cost.

A genuinely free static host would only publish the front-end files; it would **not** provide a working admin panel, persistent uploads or room synchronization. Do not describe that as a complete WEBCRAFT deployment.

### Potential always-free VM

Oracle Cloud Infrastructure documents an Always Free Ampere A1 allowance equivalent to up to 2 OCPUs and 12 GB RAM, plus 200 GB of combined block-volume storage in the tenancy's home region. This is sufficient on paper for the current Docker deployment, including its persistent volume. See [Oracle Always Free resources](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm).

This is only a deployment candidate, not an active host. Oracle sign-up generally requires phone and credit/debit-card verification; a temporary authorization hold may appear, although the card is not charged unless the account is upgraded. Always Free capacity can be unavailable in a region, and idle compute instances may be reclaimed if usage stays below Oracle's stated thresholds for seven days. See [Oracle's sign-up requirements](https://docs.oracle.com/en-us/iaas/Content/GSG/Tasks/signingup_topic-Sign_Up_for_Free_Oracle_Cloud_Promotion.htm) and [idle instance policy](https://docs.oracle.com/en-us/iaas/Content/FreeTier/freetier_topic-Always_Free_Resources.htm). Keep all resources inside the Always Free limits and do not upgrade to Pay As You Go without checking costs.

### Бесплатный адрес без покупки домена

Для бесплатного публичного адреса можно использовать DuckDNS: создать поддомен вида `имя.duckdns.org`, направить его на публичный IPv4-адрес VM и настроить автоматическое обновление IP. DuckDNS предоставляет HTTPS API обновления DNS-записи: [официальная спецификация](https://www.duckdns.org/spec.jsp).

После того как DNS начнёт указывать на VM, в Caddyfile можно указать этот поддомен вместо `your-domain.example`. Caddy сможет автоматически запросить HTTPS-сертификат, если домен корректно разрешается извне и входящие порты 80/443 доступны. Сам DuckDNS не заменяет сервер и не устраняет требования Oracle к регистрации.

### Первый запуск проверок GitHub Actions в Fork

GitHub по умолчанию не запускает Actions в Fork-репозиториях, пока владелец не включит workflows. Это объясняет отсутствие запусков CI; само по себе оно не доказывает ошибку в коде.

На телефоне откройте репозиторий `dmitryxader/open-active-theory` в GitHub, перейдите во вкладку **Actions** и подтвердите включение workflows кнопкой **I understand my workflows, go ahead and enable them** (название может отображаться немного иначе). После включения следующий push в ветку `feat/20261207/webcraft-brand-adaptation` должен запустить workflow `.github/workflows/check.yml`. Проверяйте результат в Actions: нужны успешные шаги npm test и Docker build, а не только зелёный статус файла.

## Current limitations

- The Cloudflare Worker `webcraft` is deployed and its D1 binding is configured. Public workers.dev address: `https://webcraft.webcraft-digital.workers.dev`; no custom domain was purchased.
- The admin token has been generated and stored in the D1 `admin_config` table; the token is not committed to the repository.
- The Node.js/Docker alternative is prepared but is not deployed to Render or a VM.
- GitHub Actions has no reported run for the latest branch revision, so CI has not verified the full repository build and browser tests.
- External browser acceptance, mobile/WebGL checks and a D1 backup/restore drill remain required before treating the service as production-ready.
