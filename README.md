# BritonLauncher

Красивый и полностью функциональный лаунчер **Minecraft: Java Edition** для Windows.
Построен на **Electron 45 + React 19 + TypeScript + Vite** — это не Python‑обёртка и не веб‑заглушка: весь бэкенд (загрузка версий, Fabric, Java, моды, запуск игры) написан на Node.js и работает в основном процессе Electron.

> Интерфейс полностью на русском языке. Тёмная «стеклянная» тема с четырьмя акцентами: `ember` (по умолчанию), `royal`, `tide`, `venom`.

---

## Возможности

### Главная
- Живая 3D‑сцена с воксельным островом, маяком, парящими блоками и искрами (Three.js, инстансинг, тени, адаптация под `prefers-reduced-motion`).
- 3D‑скин игрока (`skinview3d`) с процедурным скином‑маскотом для аккаунта Briton и загрузкой скина по нику.
- Карточка запуска: выбранная сборка, версия, загрузчик, Java, выделенная память, быстрый переход в консоль.
- Выпадающий список сборок, быстрые плитки «Библиотека версий», «Моды Modrinth», «Папка игры».

### Аккаунты
- **Офлайн‑аккаунты** (ник 3–16 символов, `[A-Za-z0-9_]`): несколько аккаунтов, переключение, удаление с подтверждением.
- **Microsoft‑аккаунты** по Device Code Flow (вход через браузер по коду): цепочка Microsoft → Xbox Live → XSTS → Minecraft Services, автообновление токена перед запуском.
- Для входа нужен собственный **Azure Application (Client) ID** с включённым публичным клиентом (Device Code Flow); он вводится в окне аккаунтов или в настройках.

### Библиотека версий
- Каталог версий Mojang (релизы, снапшоты, старые версии) с поиском и фильтрами.
- Установка **Vanilla** и **Fabric** (список загрузчиков Fabric Meta, выбор стабильного/конкретного).
- Несколько сборок одновременно, переименование, удаление (в том числе с файлами версии).
- Автоматический импорт версий, уже лежащих в папке игры (`versions/<id>/<id>.json`).
- Установка с прогрессом по фазам: метаданные → клиент → библиотеки → ресурсы → финализация.

### Моды (Modrinth)
- Поиск модов через официальное API Modrinth с фильтрами по загрузчику и версии Minecraft.
- Установка совместимой версии мода в `mods/`, включение/отключение (`.disabled`), удаление, открытие папки.
- Метаданные установленных модов (название, версия, иконка) хранятся в конфиге.

### Java и запуск
- Автопоиск установленных Java: `JAVA_HOME`, `PATH`, Program Files, `%APPDATA%\.minecraft\runtime`, `%APPDATA%\.britonlauncher\runtime`, скачанные лаунчером рантаймы.
- Подбор Java под версию игры (8/16/17/21+); при отсутствии нужной — автоматическая загрузка **Eclipse Temurin JRE** с Adoptium в `<userData>/runtimes`.
- Полный конвейер запуска: проверка целостности файлов, ремонт недостающих библиотек, распаковка natives, подстановка аргументов JVM и игры (включая legacy и Fabric‑наследование), логирование stdout/stderr с очисткой ANSI, сводка ошибок при падении, остановка процесса по `taskkill /T /F`.

### Настройки
- Память (RAM) с шагом 512 МБ, путь к Java, папка игры (можно указать существующую `.minecraft`), дополнительные JVM‑аргументы.
- Выбор темы, сворачивание лаунчера при запуске игры, сброс/открытие папок.
- Консоль запуска (панель внизу) с живыми логами и копированием.

---

## Быстрый старт

Требования: Windows 10/11 x64, Node.js 22+ (проверено на Node 26), npm.

```powershell
npm install

npm run dev        # Vite dev-сервер + Electron (горячая перезагрузка UI)
npm run dev:web    # только веб-превью в браузере (mock-бэкенд, реальный Modrinth)
npm run build      # сборка renderer в dist/
npm start          # build + запуск Electron из dist/
npm run dist:dir   # распакованное приложение в release/win-unpacked
npm run dist       # NSIS-инсталлятор release/BritonLauncher-Setup-2.0.0.exe
npm run icons      # перегенерация иконок из build/icon.png
```

> В PowerShell используйте `npm.cmd` / `npx.cmd`, если политика выполнения блокирует `.ps1`‑обёртки.

---

## Где хранятся данные

По умолчанию всё лежит в `%APPDATA%\BritonLauncher`:

| Путь | Назначение |
| --- | --- |
| `config.json` | аккаунты, сборки, настройки, метаданные модов |
| `game/` | папка игры по умолчанию (`versions`, `libraries`, `assets`, `mods`, `natives`) |
| `runtimes/` | скачанные лаунчером Temurin JRE |
| `cache/` | кэш манифеста и описаний версий Mojang |
| `logs/latest.log` | последний лог запуска |

Папку игры можно сменить в настройках — например, указать существующую `.minecraft` (версии из неё импортируются автоматически).
Для изолированных запусков/тестов переменная окружения `BRITON_USER_DATA` переопределяет каталог `userData`.

> Токены Microsoft хранятся локально в `config.json` и никогда не передаются рендереру (в публичный конфиг попадают только безопасные поля). Используются только официальные API Microsoft, Xbox Live и Minecraft Services.

---

## Структура проекта

```
electron/
  main.cjs              главный процесс: окно, IPC, жизненный цикл
  preload.cjs           безопасный мост window.briton (contextIsolation)
  lib/
    store.cjs           конфиг, пути, импорт версий, persistence
    network.cjs         fetch с таймаутами, ретраями, SHA‑1 и пулом загрузок
    mojang.cjs          манифест, версии, правила ОС, библиотеки, слияние цепочек
    installer.cjs       установка Vanilla и Fabric, маркер .briton-installed
    java.cjs            детект Java, выбор по версии, загрузка Temurin
    launcher.cjs        сборка аргументов, natives, запуск и логи Minecraft
    auth.cjs            офлайн‑ и Microsoft‑аккаунты (Device Code Flow)
    modrinth.cjs        поиск/установка/управление модами Modrinth
    bus.cjs, util.cjs   шина событий, задачи прогресса, утилиты
src/
  pages/                HomePage, LibraryPage, ModsPage, SettingsPage
  components/           Sidebar, Titlebar, AccountModal, ConsoleDrawer, VoxelScene, SkinModel, …
  lib/                  bridge.ts (IPC/mock), mock.ts (веб‑превью), skin.ts, format.ts
  styles/               base, layout, home, library, settings, account
  store.ts              zustand‑стор и подписка на события main‑процесса
scripts/                dev.mjs (Vite + Electron), gen-icons.mjs
build/                  icon.png, icon.ico (ресурсы electron-builder)
dist/                   собранный renderer (генерируется)
release/                артефакты electron-builder (генерируется)
```

### Как это работает
- **Main process** держит всё состояние и доступ к файловой системе/сети; рендерер общается с ним только через IPC‑каналы, описанные в `preload.cjs` (`window.briton`).
- **События** (`task:progress`, `launch:state`, `launch:log`, `config:updated`) транслируются через `bus.cjs` в рендерер и обновляют zustand‑стор.
- **Веб‑превью** (`npm run dev:web`) автоматически использует mock‑мост `src/lib/mock.ts`, поэтому весь интерфейс можно смотреть в браузере без Electron.
- **Установка** идемпотентна: `downloadFile` пропускает файлы с совпадающим размером/SHA‑1, а маркер `.briton-installed` в папке версии позволяет быстро проверять целостность перед запуском.
- **Безопасность**: `contextIsolation: true`, `nodeIntegration: false`, навигация наружу запрещена (внешние ссылки открываются в системном браузере), CSP в `index.html`.

---

## Примечания

- Microsoft‑вход требует зарегистрировать приложение в Azure (тип «Mobile and desktop applications», включить «Allow public client flows») и указать его Client ID. Без него доступны офлайн‑аккаунты.
- Офлайн‑аккаунты подходят для одиночной игры и LAN, но не для лицензионных серверов.
- Сборка не подписана код‑сертификатом, поэтому Windows SmartScreen может показать предупреждение при первом запуске инсталлятора.
- Проект не связан с Mojang Studios и Microsoft. Minecraft — товарный знак Mojang Synergies AB.
- Лицензия: MIT.
