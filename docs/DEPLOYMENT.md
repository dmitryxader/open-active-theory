# Production deployment

WEBCRAFT currently runs as a Node.js HTTP/WebSocket service. Do not deploy it as a static-only website: the admin API, dynamic CMS routes, uploads, local search and room synchronization require the server.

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

- The container image and deployment files are prepared in the repository; no production host or domain has been provisioned.
- A public deployment still requires a host with persistent storage and HTTPS.
- The admin token must be generated and stored by the deployment owner.
- GitHub Actions currently has no reported run or status for the latest branch commit, so CI has not verified this revision.
- Browser-based production acceptance and a backup/restore drill remain required before treating the service as production-ready.
