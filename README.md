# Antigravity Russifier

Неофициальный плагин, который переводит интерфейс **Google Antigravity** и панели установленных плагинов на русский язык прямо во время работы.

> Не связан с Google. Это локальный плагин-переводчик, который меняет только подписи в DOM. Он не обходит авторизацию, не меняет аккаунт и не отправляет данные в сеть.

## Возможности

- **2200+ строк** интерфейса и **150+ правил** для динамических строк.
- Меню, сайдбар, настройки, кнопки, плейсхолдеры, тултипы, `aria-label`.
- Панели плагинов: Claude Studio, Usage, Work Plan, Community Plugins, Chat Tokens.
- Русские падежи и числа: «3 файла изменено», «1 файл изменён», «5 файлов изменено».
- Аккуратно пропускает код, чаты, терминал, редактор и Monaco.
- Панель управления: статус, найденный порт, число окон, размер словаря, вкл/выкл.
- Локальный словарь, без сети и телеметрии.
- Опционально приводит панель Work Plan к дизайну Antigravity.

## Требования

- **Antigravity 2.33+** (проверено на 2.35.2, Linux).
- **Node.js 22+** (в Antigravity уже есть встроенный Node, отдельная установка обычно не нужна).
- Запуск Antigravity с флагом `--remote-debugging-port=0`.
- Linux или macOS. Windows не тестировался: пути к `DevToolsActivePort` отличаются.

## Установка

### Вариант 1. Клонировать сразу в папку плагинов

```bash
git clone https://github.com/artMF-tech/agy-russifier.git \
  ~/.gemini/config/plugins/agy-russifier
```

### Вариант 2. Установщик

```bash
git clone https://github.com/artMF-tech/agy-russifier.git /tmp/agy-russifier
bash /tmp/agy-russifier/install.sh
```

Установщик:

1. Копирует плагин в `~/.gemini/config/plugins/agy-russifier`.
2. Создаёт `~/.local/bin/antigravity-ru` — запуск Antigravity с нужным флагом.
3. Создаёт ярлык «Antigravity (RU)» в меню приложений.

Если Antigravity установлен в нестандартное место:

```bash
ANTIGRAVITY_BIN=/path/to/antigravity bash install.sh
```

Только плагин, без ярлыка:

```bash
bash install.sh --no-launcher
```

### После установки

1. **Полностью закройте Antigravity** (включая трей).
2. Запустите через `antigravity-ru` или ярлык **«Antigravity (RU)»**.
3. Откройте **Customizations → Installed** и включите плагин **«Русификатор»**.
4. В правой вспомогательной панели (`+`) откройте **«Русификатор»**.

Через 2–3 секунды после старта интерфейс станет русским. В панели должен быть статус **«переводит»** и найденный DevTools-порт.

## Как это работает

```
Antigravity (Electron)
        │  пишет ~/.config/Antigravity/DevToolsActivePort
        ▼
sidecar: sidecars/russifier/main.mjs
        │  подключается по Chrome DevTools Protocol
        ▼
renderer: translator.js
        │  словарь + правила + MutationObserver
        ▼
русские подписи в DOM
```

1. **Sidecar** стартует вместе с Antigravity и ищет файл `DevToolsActivePort`.
2. Подключается к `/json/list` и attaches ко всем страницам и iframe.
3. Внедряет `translator.js` через `Page.addScriptToEvaluateOnNewDocument` и сразу в текущий DOM.
4. Переводчик обходит текстовые узлы и атрибуты `title`, `aria-label`, `placeholder`, `alt`, `value`.
5. Точные совпадения берутся из `dict/ru.json`, динамические строки — из правил.
6. `MutationObserver` переводит новые элементы, которые появляются после рендера.
7. При выключении плагина оригинальный текст восстанавливается.

Подробнее: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Словарь и правила

`dict/ru.json`:

```json
{
  "dict": { "Settings": "Настройки", "New Conversation": "Новый чат" },
  "rules": [
    ["^(\\d+) files? changed$", "", ["$1 файл изменён", "$1 файла изменено", "$1 файлов изменено"]]
  ]
}
```

- `dict` — точные совпадения английской строки и русского текста.
- `rules` — регулярное выражение, флаги и замена. Массив из трёх строк — формы для русского счёта.
- `$1`, `$2` подставляют группы из регулярного выражения.

Как добавить свои строки: [docs/TRANSLATIONS.md](docs/TRANSLATIONS.md).

## Что переводится и что нет

**Переводится**

- меню, сайдбар, кнопки, диалоги, настройки;
- подсказки и плейсхолдеры;
- панели плагинов;
- динамические строки с числами, датами и лимитами.

**Не переводится**

- содержимое чатов и сообщений агента;
- код, `pre`, `code`, терминал, Monaco;
- нативные меню Electron (правый клик, трей, системные диалоги);
- имена файлов, моделей и плагинов.

## Ограничения

- Нужен DevTools-порт. Без `--remote-debugging-port=0` плагин не может менять DOM.
- Нативные меню Electron остаются английскими: они вне DOM.
- После обновления Antigravity новые строки будут английскими, пока словарь не пополнят.
- Русский текст длиннее английского: в узких кнопках возможны переносы.
- Плагин может конфликтовать с другими переводчиками (например, встроенным i18n Claude Studio). Поставьте Claude Studio язык `en` или отключите его перевод страниц.

## Совместимость

| Плагин | Поведение |
|---|---|
| Claude Studio | поставьте язык `en`, иначе его движок может перетирать перевод |
| Chat Tokens | есть собственный переключатель RU/EN; конфликтов нет |
| Usage, Work Plan, Community Plugins | переводятся штатно |
| Work Plan | дополнительно получает стили Antigravity из `styles.json` |

## Отладка

| Симптом | Что проверить |
|---|---|
| Панель показывает «DevTools-порт не найден» | Antigravity запущен без флага. Закройте и запустите через `antigravity-ru` |
| Плагин не появился | Проверьте `~/.gemini/config/plugins/agy-russifier/plugin.json` и перезапустите приложение |
| Часть строк осталась английской | Строки нет в словаре. Добавьте в `dict/ru.json` и перезапустите плагин |
| Перевод пропал после обновления | Обновите словарь или откройте issue с английской строкой |
| Панель не открывается | Проверьте `~/.gemini/antigravity/plugin_data/agy-russifier/russifier.log` |

Лог: `~/.gemini/antigravity/plugin_data/agy-russifier/russifier.log`  
Статус: `~/.gemini/antigravity/plugin_data/agy-russifier/status.json`

## Приватность

- Никаких сетевых запросов.
- Словарь и настройки лежат локально.
- Плагин читает только DOM запущенного приложения и `DevToolsActivePort`.
- Содержимое чатов не собирается и не переводится.

## Удаление

```bash
rm -rf ~/.gemini/config/plugins/agy-russifier
rm -f ~/.local/bin/antigravity-ru ~/.local/share/applications/antigravity-ru.desktop
```

Или:

```bash
bash uninstall.sh --launcher
```

## Благодарности

- Английские ключи словаря взяты из локалей [eosglyph/agy-claude-studio](https://github.com/eosglyph/agy-claude-studio) (MIT).
- Русские переводы: машинный черновик + ручной глоссарий.
- Вдохновение и дизайн-токены: Antigravity и Claude Studio.

## Лицензия

MIT. См. [LICENSE](LICENSE) и [NOTICE](NOTICE).

---

**English:** Unofficial Russian localization plugin for Google Antigravity. It attaches to the Electron renderer over the DevTools protocol and translates UI strings with a local dictionary. Requires launching Antigravity with `--remote-debugging-port=0`. Not affiliated with Google. MIT licensed.
