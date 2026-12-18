# HTTPS-деплой «Финтрекера» (подготовка)

Статус: **заблокировано** — пока нет сервера и домена. Ниже — готовый план и шаблоны,
чтобы после появления VPS и домена развернуть приложение и установить PWA на телефон.

> Важно: для установки PWA, работы service worker и уведомлений нужен именно HTTPS
> с валидным сертификатом (исключение — `localhost`, но на телефон его не поставить).

## Что понадобится

- VPS с публичным IP (подойдёт самый простой, 1 vCPU / 1 GB RAM).
- Домен или поддомен, A-запись которого указывает на IP сервера.
- Открытые порты 80 и 443 (80 нужен для получения и обновления сертификата).
- Python 3.12+ (проверено на 3.14), Node.js 20+ (для сборки фронтенда), Caddy или nginx.
- `gunicorn` в виртуальном окружении backend (ставится на сервере, см. шаблон systemd).

## Схема

Один домен `https://fintracker.example.com`:

- `/api/*`, `/admin/*`, `/static/*` → Django (gunicorn на `127.0.0.1:8000`);
- всё остальное → статика из `web/frontend/dist` с SPA-fallback на `index.html`;
- TLS завершается на Caddy/nginx (Let's Encrypt).

Фронтенд и API на одном origin, поэтому CORS в production фактически не нужен.
Если API выносится на отдельный поддомен, нужно собрать фронтенд с
`VITE_API_URL=https://api.example.com/api` и прописать origin фронтенда в
`CORS_ALLOWED_ORIGINS` и `CSRF_TRUSTED_ORIGINS`.

## 1. Backend

На сервере (пример для `/srv/fintracker`):

```bash
cd /srv/fintracker/backend
python3 -m venv venv
venv/bin/pip install -r requirements.txt gunicorn
cp .env.example .env
```

Заполнить `backend/.env` (минимум):

```dotenv
DJANGO_SECRET_KEY=<длинный случайный секрет>
DJANGO_DEBUG=False
DJANGO_ALLOWED_HOSTS=fintracker.example.com
DJANGO_TIME_ZONE=Asia/Almaty
DJANGO_USE_X_FORWARDED_PROTO=True
FRONTEND_URL=https://fintracker.example.com
CORS_ALLOWED_ORIGINS=https://fintracker.example.com
CSRF_TRUSTED_ORIGINS=https://fintracker.example.com

# Реальная отправка писем для сброса пароля
DJANGO_EMAIL_BACKEND=django.core.mail.backends.smtp.EmailBackend
EMAIL_HOST=...
EMAIL_PORT=587
EMAIL_HOST_USER=...
EMAIL_HOST_PASSWORD=...
EMAIL_USE_TLS=True
EMAIL_USE_SSL=False
DEFAULT_FROM_EMAIL=Финтрекер <no-reply@fintracker.example.com>

# По желанию: путь к SQLite вне кода
# DJANGO_DB_NAME=/var/lib/fintracker/db.sqlite3
```

Миграции и статика:

```bash
venv/bin/python manage.py migrate
venv/bin/python manage.py collectstatic --noinput
venv/bin/python manage.py createsuperuser  # по желанию, для /admin
```

Секрет можно сгенерировать: `python3 -c "import secrets; print(secrets.token_urlsafe(50))"`.

При `DJANGO_DEBUG=False` backend проверяет конфигурацию при старте и не запускается
с небезопасными значениями по умолчанию: секрет должен быть не короче 50 символов,
`DJANGO_ALLOWED_HOSTS` — содержать production-домен без `localhost` и `*`,
`FRONTEND_URL` — начинаться с `https://`, почта — использовать SMTP-backend,
`DJANGO_USE_X_FORWARDED_PROTO=True`, а `AUTH_COOKIE_SECURE=True` (выставляется
автоматически при `DEBUG=False`). Проверка без запуска сервера:
`venv/bin/python manage.py check --deploy`.

Сервис systemd — см. `deploy/fintracker-backend.service.example`.

## 2. Frontend

Собрать на сервере или локально и скопировать `dist`:

```bash
cd /srv/fintracker/web/frontend
npm ci
npm run build
```

При одном домене `VITE_API_URL` не нужен (по умолчанию клиент ходит на
`http://localhost:8000/api` — **это важно**: перед сборкой для production задайте
`VITE_API_URL=https://fintracker.example.com/api`). Пример:

```bash
VITE_API_URL=https://fintracker.example.com/api npm run build
```

Без этого шага собранный фронтенд будет обращаться к `localhost:8000`.

## 3. Reverse proxy и HTTPS

- **Caddy (рекомендуется)**: скопировать `deploy/Caddyfile.example` в `/etc/caddy/Caddyfile`,
  заменить `DOMAIN` и `/srv/fintracker`, запустить `caddy run`/`systemctl reload caddy`.
  Сертификат Let's Encrypt выпустится автоматически. Шаблон также добавляет CSP
  (`default-src 'self'`, без inline-скриптов; `'unsafe-inline'` в `style-src` нужен
  только динамическим `style`-атрибутам React), HSTS, `-Server` и лимит тела
  запроса 10 МБ.
- **nginx**: аналог — `server` на 443 с `ssl_certificate` (certbot), `location /api/`,
  `/admin/`, `/static/` через `proxy_pass http://127.0.0.1:8000`, остальное —
  `root .../dist` + `try_files $uri /index.html`. Добавьте `client_max_body_size 10m`
  и те же заголовки безопасности (HSTS, `X-Content-Type-Options`, `Referrer-Policy`,
  `Content-Security-Policy` из `deploy/Caddyfile.example`, `X-Frame-Options: DENY`).
  Для `sw.js` — `Cache-Control: no-cache`.

## Сессии, CSRF и лимиты публичных форм

- После входа/регистрации токен хранится в HttpOnly-cookie `fintracker_session`
  (`Secure` в production, `SameSite=Lax`, `Path=/api/`); фронтенд не хранит токен в
  `localStorage`. Для запросов, изменяющих данные, клиент отправляет заголовок
  `X-CSRFToken` из cookie `csrftoken` (double-submit). Bearer-заголовок оставлен
  только для тестов и API-клиентов.
- Лимиты попыток входа, регистрации и сброса пароля хранятся в таблице
  `RateLimitBucket` (общие для всех worker'ов) и считаются по IP (с учётом
  `TRUSTED_PROXY_IPS`) и по аккаунту/email; ответ сброса пароля одинаков для
  существующего и несуществующего email, лишние запросы получают `429` с `Retry-After`.
- Ссылка сброса пароля содержит `uid` в пути, а токен — во фрагменте
  (`/reset-password/<uid>#token=...`): фрагмент не отправляется на сервер и не
  попадает в access-логи прокси и `Referer`. Не включайте логирование query/path
  страницы сброса; старые ссылки с токеном в пути продолжают работать.
- CSV-импорт ограничен 5 МБ, 20 000 строк и 10 МБ тела запроса на прокси.

Проверка после запуска:

```bash
curl -I https://fintracker.example.com/
curl https://fintracker.example.com/api/currencies/
```

## CI/CD (GitHub Actions)

CI — `.github/workflows/ci.yml`: на каждый push/PR запускаются backend-тесты, lint/build
фронтенда и Playwright E2E.

CD — `.github/workflows/deploy.yml`: деплой на сервер по SSH.

- **Ручной запуск**: Actions → Deploy → Run workflow (ветка `main`).
- **Автоматически после зелёного CI на `main`**: задайте переменную репозитория
  `DEPLOY_ENABLED=true`. Пока переменная не задана, автозапуск пропускается.

Что делает деплой: собирает фронтенд с `VITE_API_URL=https://<DEPLOY_DOMAIN>/api`,
копирует `backend/` и `web/frontend/dist/` через `rsync` (не затрагивая `venv/`,
`.env`, базы и `staticfiles/`), на сервере ставит Python-зависимости и `gunicorn`,
выполняет `migrate` и `collectstatic`, перезапускает `fintracker-backend` и проверяет
`https://<DEPLOY_DOMAIN>/` и `/api/currencies/`.

Что нужно один раз настроить:

1. На сервере — backend по разделу 1, systemd-юнит `fintracker-backend`, Caddy/nginx
   по разделу 3, а также `rsync`, `python3-venv` и право деплой-пользователя
   перезапускать сервис без пароля:
   ```bash
   sudo visudo -f /etc/sudoers.d/fintracker-deploy
   # fintracker ALL=(root) NOPASSWD: /bin/systemctl restart fintracker-backend
   ```
   (подставьте своего `DEPLOY_USER`; путь к `systemctl` проверьте через `which systemctl`).
2. SSH-ключ деплоя: `ssh-keygen -t ed25519 -f fintracker_deploy -N ""`, публичный ключ
   добавить в `~/.ssh/authorized_keys` пользователя `DEPLOY_USER`.
3. Secrets репозитория (Settings → Secrets and variables → Actions → Secrets):
   - `DEPLOY_HOST` — IP или домен сервера;
   - `DEPLOY_USER` — SSH-пользователь (например, `fintracker`);
   - `DEPLOY_SSH_KEY` — содержимое приватного ключа `fintracker_deploy`;
   - `DEPLOY_KNOWN_HOSTS` — вывод `ssh-keyscan -H <сервер>`.
4. Variables (вкладка Variables):
   - `DEPLOY_DOMAIN` — домен без схемы, например `fintracker.example.com`;
   - `DEPLOY_PATH` — необязательно, по умолчанию `/srv/fintracker`;
   - `DEPLOY_ENABLED` — `true`, если нужен автодеплой после успешного CI.

Секреты должны быть заданы в Environment `production` или на уровне репозитория —
workflow использует environment `production`.

## 4. Регулярные платежи по расписанию

Автозапись операций уже срабатывает лениво при любом авторизованном API-запросе.
Чтобы операции создавались даже если никто не заходил, добавьте cron:

```cron
0 6 * * * cd /srv/fintracker/backend && venv/bin/python manage.py generate_regular_payments >> /var/log/fintracker-payments.log 2>&1
```

Команда идемпотентна: повторный запуск не создаёт дублей за тот же месяц.

## 5. Проверка PWA на телефоне

1. Открыть `https://fintracker.example.com` в Chrome (Android) или Safari (iOS).
2. Установить приложение на домашний экран (Android: меню → «Установить приложение»;
   iOS: «Поделиться» → «На экран “Домой”»).
3. Войти в аккаунт, добавить счёт и категорию расхода.
4. В «Настройках» включить «Напоминания о платежах» и разрешить уведомления.
5. Проверить, что приложение открывается в standalone-режиме без адресной строки,
   а в день платежа приходит локальное уведомление (пока приложение открыто или
   при повторном открытии в тот же день).

## Чек-лист перед запуском

- [ ] `DJANGO_DEBUG=False`, задан `DJANGO_SECRET_KEY` длиной не менее 50 символов
- [ ] `DJANGO_ALLOWED_HOSTS`, `FRONTEND_URL`, `CORS_ALLOWED_ORIGINS`,
      `CSRF_TRUSTED_ORIGINS` указывают на реальный HTTPS-домен
- [ ] Включён `DJANGO_USE_X_FORWARDED_PROTO=True`, порт gunicorn не открыт наружу
- [ ] `venv/bin/python manage.py check --deploy` проходит без ошибок
- [ ] Фронтенд собран с `VITE_API_URL=https://<домен>/api`
- [ ] Настроен SMTP (иначе при `DJANGO_DEBUG=False` backend не запустится и письма сброса пароля не уйдут)
- [ ] Сессия работает через HttpOnly-cookie, небезопасные запросы требуют `X-CSRFToken`
- [ ] Отдаётся CSP-заголовок, консоль браузера без CSP-ошибок, лимит тела запроса на прокси задан
- [ ] Токен сброса пароля передаётся во фрагменте URL и не попадает в access-логи/Referer
- [ ] `migrate` и `collectstatic` выполнены, статика отдаётся
- [ ] Настроен cron для `generate_regular_payments`
- [ ] Сделан бэкап SQLite-базы (`backend/db.sqlite3` или `DJANGO_DB_NAME`)
- [ ] HTTPS-сертификат валиден, `sw.js` отдаётся с `no-cache`
- [ ] Заданы Secrets/Vars для `.github/workflows/deploy.yml`, ручной деплой прошёл health-check
- [ ] PWA устанавливается на телефон, уведомления включаются

## Ограничения текущей заготовки

- Реальный сервер, домен и сертификат не настроены — этот документ не заменяет деплой.
- Фоновые push-уведомления при полностью закрытом приложении не входят в эту задачу
  (см. бэклог в `PLAN.md`): нужны VAPID-ключи, хранение push-подписок и отправка с сервера.
- SQLite подходит для одного инстанса gunicorn; при росте нагрузки стоит перейти на PostgreSQL.
