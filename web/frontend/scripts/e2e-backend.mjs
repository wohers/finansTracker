/**
 * Запускает изолированный backend для Playwright E2E:
 * - отдельная SQLite-база db.e2e.sqlite3 (пересоздаётся при каждом старте);
 * - порт 127.0.0.1:8001, чтобы не пересекаться с обычным dev-сервером;
 * - CORS/CSRF разрешают E2E-фронтенд на 127.0.0.1:5273;
 * - часовой пояс берётся из системы, чтобы даты в браузере и backend совпадали.
 */
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, rmSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const scriptDir = path.dirname(fileURLToPath(import.meta.url))
const backendDir = path.resolve(scriptDir, '../../../backend')
const dbPath = path.join(backendDir, 'db.e2e.sqlite3')
const port = process.env.E2E_BACKEND_PORT ?? '8001'
const frontendPort = process.env.E2E_FRONTEND_PORT ?? '5273'
const frontendOrigin = `http://127.0.0.1:${frontendPort}`

function findPython() {
  if (process.env.E2E_PYTHON) {
    return process.env.E2E_PYTHON
  }
  const venvPython =
    process.platform === 'win32'
      ? path.join(backendDir, 'venv', 'Scripts', 'python.exe')
      : path.join(backendDir, 'venv', 'bin', 'python')
  if (existsSync(venvPython)) {
    return venvPython
  }
  return process.platform === 'win32' ? 'python' : 'python3'
}

const python = findPython()
const systemTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone

const env = {
  ...process.env,
  DJANGO_DB_NAME: dbPath,
  DJANGO_DEBUG: 'True',
  DJANGO_ALLOWED_HOSTS: '127.0.0.1,localhost',
  DJANGO_EMAIL_BACKEND: 'django.core.mail.backends.locmem.EmailBackend',
  CORS_ALLOWED_ORIGINS: frontendOrigin,
  CSRF_TRUSTED_ORIGINS: frontendOrigin,
  FRONTEND_URL: frontendOrigin,
}
if (systemTimeZone) {
  env.DJANGO_TIME_ZONE = systemTimeZone
}

if (process.env.E2E_KEEP_DB !== '1' && existsSync(dbPath)) {
  rmSync(dbPath, { force: true })
}

const migrate = spawnSync(python, ['manage.py', 'migrate', '--noinput'], {
  cwd: backendDir,
  env,
  stdio: 'inherit',
})
if (migrate.error) {
  console.error('Не удалось запустить Python:', migrate.error.message)
  console.error('Укажите интерпретатор в E2E_PYTHON или создайте backend/venv.')
  process.exit(1)
}
if (migrate.status !== 0) {
  process.exit(migrate.status ?? 1)
}

// Свежая SQLite-база пустая: без валют не проходит даже регистрация.
// В рабочей базе они загружаются через django_currency_updater (сеть), а E2E-прогон
// должен быть офлайн и детерминированным.
const seedCurrencies = `
from app.models import Currency

rows = [
    ("USD", "US Dollar", "$", "1", True),
    ("RUB", "Russian Ruble", "\\u20bd", "0.011", False),
    ("CNY", "Chinese Yuan", "\\u00a5", "0.14", False),
    ("KZT", "Kazakhstani Tenge", "\\u20b8", "0.002", False),
    ("EUR", "Euro", "\\u20ac", "1.08", False),
    ("GBP", "British Pound", "\\u00a3", "1.27", False),
]
for code, name, symbol, rate, is_base in rows:
    Currency.objects.update_or_create(
        code=code,
        defaults={
            "name": name,
            "symbol": symbol,
            "rate_to_usd": rate,
            "is_base": is_base,
            "is_active": True,
        },
    )
print("E2E currencies:", Currency.objects.count())
`
const seed = spawnSync(python, ['manage.py', 'shell', '-c', seedCurrencies], {
  cwd: backendDir,
  env,
  stdio: 'inherit',
})
if (seed.status !== 0) {
  process.exit(seed.status ?? 1)
}

const server = spawn(
  python,
  ['manage.py', 'runserver', `127.0.0.1:${port}`, '--noreload'],
  {
    cwd: backendDir,
    env,
    stdio: 'inherit',
  },
)

const shutdown = () => {
  if (!server.killed) {
    server.kill()
  }
}
process.on('SIGTERM', shutdown)
process.on('SIGINT', shutdown)
server.on('exit', (code) => process.exit(code ?? 0))
