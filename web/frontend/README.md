# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://github.com/Rel1cx/eslint-react/tree/main/packages/plugins/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

## PWA

Приложение собирается как PWA через `vite-plugin-pwa` (Workbox). Service worker работает только в production-сборке:

```bash
npm run build
npm run preview -- --host 127.0.0.1 --port 4173
```

Что внутри:

- `manifest.webmanifest` генерируется из конфига в `vite.config.ts`, иконки лежат в `public/` и создаются из `public/logo.svg`.
- Precaching оболочки: HTML, JS, CSS, иконки и манифест. Любой маршрут SPA офлайн открывается через `navigateFallback`.
- GET-запросы к `/api/` кэшируются стратегией `NetworkFirst` на 24 часа (`api-cache`). Ответы `/login/`, `/register/`, `/logout/` не кэшируются.
- Обновление SW — по кнопке «Обновить» в уведомлении, без принудительной перезагрузки.
- При выходе из аккаунта `api-cache` очищается, чтобы данные не остались на устройстве.
- Backend разрешает CORS с `http://localhost:4173` для проверки production-сборки.

Установка на телефон требует HTTPS (или `localhost`). Для теста на устройстве в локальной сети нужен туннель или деплой; план HTTPS-деплоя и шаблоны — в `docs/DEPLOYMENT.md` и `deploy/`.

## E2E-тесты

Сквозные сценарии на Playwright лежат в `e2e/`. Запуск:

```bash
npm run test:e2e
```

Тесты сами поднимают изолированный backend на `127.0.0.1:8001` с отдельной базой `backend/db.e2e.sqlite3` (пересоздаётся при старте, валюты засеиваются автоматически) и Vite dev server на `127.0.0.1:5273`.

- Нужны зависимости backend (`backend/venv` или переменная `E2E_PYTHON` с путём к Python) и браузер Playwright: `npx playwright install chromium`.
- Если скачивать браузер Playwright не хочется, можно переиспользовать установленный Chrome/Edge: `PLAYWRIGHT_CHANNEL=chrome npm run test:e2e` (или `msedge`).
- `npm run test:e2e:ui` — интерактивный режим, `npm run test:e2e:report` — открыть HTML-отчёт.

