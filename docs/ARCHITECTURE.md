# Архитектура

## Компоненты

```
agy-russifier/
├── plugin.json                     # манифест Antigravity
├── sidecars/russifier/
│   ├── sidecar.json                # запуск sidecar вместе с приложением
│   └── main.mjs                    # CDP-клиент, словарь, панель, API
├── translator.js                   # переводчик, который живёт в renderer
├── dict/ru.json                    # словарь и правила
└── styles.json                     # CSS-инъекции для отдельных плагинов
```

## Поток

1. Antigravity запускается с `--remote-debugging-port=0` и пишет порт в
   `~/.config/Antigravity/DevToolsActivePort`.
2. Sidecar стартует вместе с приложением. Он читает порт и запрашивает
   `http://127.0.0.1:<port>/json/list`.
3. Для каждой цели (`page`, `iframe`, webview) открывается WebSocket CDP.
4. Выполняется:
   - `Runtime.enable`
   - `Page.enable`
   - `Page.addScriptToEvaluateOnNewDocument` с исходником переводчика
   - `Runtime.evaluate` для уже загруженного DOM
5. `translator.js` получает словарь через `window.__AGY_RU__`.
6. `MutationObserver` следит за новыми узлами и атрибутами.
7. При обновлении `dict/ru.json` sidecar перечитывает файл и переинжектирует
   новую версию; старый observer уничтожается, текст восстанавливается.

## Что именно переводится

- текстовые узлы;
- `title`, `aria-label`, `placeholder`, `alt`;
- `value` у `input[type=button|submit|reset]`;
- shadow DOM (обход `element.shadowRoot`).

## Что пропускается

- `script`, `style`, `noscript`, `code`, `pre`, `kbd`, `samp`, `var`, `textarea`;
- `.monaco-editor`, `.xterm`, `.terminal`, `.cm-editor`;
- `[contenteditable]`, `[role=log]`;
- контейнеры сообщений: `agent-response`, `planner-response-text`, `user-message*`;
- встроенный браузер Antigravity;
- названия чатов и проектов в сайдбаре (текст, но не кнопки).

## Почему CDP

У Antigravity нет публичного API для локализации интерфейса. CDP позволяет
добавить скрипт в renderer без изменения `app.asar`, поэтому:

- установка не ломает подпись приложения;
- обновление Antigravity не требует переустановки;
- всё можно выключить одной кнопкой.

## Безопасность

- Sidecar слушает только `127.0.0.1`.
- Сеть не используется.
- Словарь и настройки — локальные файлы.
- Плагин не читает буфер обмена, cookies и содержимое чатов.
- CDP-порт открыт только на loopback; на время работы его видит любой
  локальный процесс — это особенность отладочного порта Electron.

## Ограничения

- Нативные меню Electron вне DOM.
- Строки, которые рисуются в canvas (например, некоторые графики), не переводятся.
- Новые строки после обновления Antigravity остаются английскими до пополнения словаря.
- Текст, который приходит с сервера в чат, не переводится — это содержимое, а не UI.
