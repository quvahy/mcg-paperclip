# Рабочий Paperclip из исходников

Текущее состояние с 5 декабря 2026: production работает из immutable image. Возврат в dev выполняется явной командой, см. [runtime-modes.md](runtime-modes.md). Ниже сохранена история первоначального source runtime. Старый image, снимки и before-конфигурации после успешного выпуска удалены по запросу владельца; описанный исторический откат через них больше не доступен.

3 декабря 2026 года рабочий `https://maxcr.online` переведён на исходники из `/opt/mcg-paperclip`, ветка `mcg`. GitHub `quvahy/mcg-paperclip` остаётся центральным репозиторием. PostgreSQL, ключи, подключения, аккаунты, файлы и Wiki сохранены. Запускается один экземпляр Paperclip.

## Запуск

Исходники хоста подключены в `/app` рабочего контейнера. Уже существующий `mcg-paperclip:2026.1106.0-mcg.40` используется как готовая среда Node/pnpm/CLI; новый image для переключения не собирался. Команда приложения: `pnpm dev:once`. Это штатный idle-supervisor Paperclip: Vite обслуживает frontend из исходников, backend перезапускается при изменениях после завершения активных запусков.

На хосте не устанавливались Node, pnpm и Rust. Linux dependencies и базовые build artifacts перенесены из рабочего образа в ignored-каталоги checkout. TypeScript Runner и Plugin SDK пересобраны из исходников. Недостающий React link Wiki восстановлен на установленную версию 19.2.8. Copilot assets восстановлены официальным установщиком с проверкой pins, проверка целостности не отключалась.

`deploy/mcg/compose.source.yaml` является безопасным для Git шаблоном. Его рабочая копия `/opt/paperclip/compose.override.yaml` автоматически дополняет существующий `/opt/paperclip/compose.yaml`. Основной Compose и его секреты остаются на сервере. Все сервисы используют прежнюю сеть `paperclip_default`.

Постоянные mounts: `/opt/paperclip/data` в `/paperclip`, `/mnt/mcg-shared` в `/shared` с `rslave`, существующий external volume `mcg_wiki` в `/paperclip/wiki`. Два старых storage hotfix mounts убраны: исправления находятся в исходниках.

## Почему изменён dev-runner

Обычный dev-runner меняет deployment/exposure/auth mode при запуске. Для рабочего домена это неприемлемо. Opt-in `PAPERCLIP_DEV_PRESERVE_DEPLOYMENT=true` сохраняет существующие production-параметры. Без этого флага upstream-поведение не меняется. Флаг `autoRestartDevServerWhenIdle` включён через штатный API настроек Paperclip; исходное значение сохранено для отката.

`NODE_ENV=production`, authenticated/public mode, public URL, секреты и URL базы сохраняются. Supervisor поддерживает штатную подготовку Runner/SDK и preflight миграций. В текущем checkout новых SQL-миграций нет. Правки схемы базы нужно выполнять как отдельную миграцию Paperclip, учитывая штатное поведение dev-supervisor, а не рассчитывать на откат одного исходного файла.

## HTTPS HMR

В `server/src/app.ts` добавлены необязательные `PAPERCLIP_VITE_HMR_CLIENT_PORT` и `PAPERCLIP_VITE_HMR_PATH`. Слушатель остаётся на внутреннем 13100, браузер подключается через `wss://maxcr.online/__paperclip_hmr` на 443. Nginx направляет только этот путь в HMR listener. Дополнительные публичные порты и DNS не создавались. Обычные API, WebSockets и MCP маршруты сохранены.

Vite разрешён hostname `maxcr.online`. Репозиторий не содержит `.env` прода, ключей, дампов и клиентских файлов. Права на generated outputs/cache выданы штатному пользователю контейнера, tracked source остаётся доступным для редактирования по SSH.

## Работа с кодом

Редактировать frontend: `/opt/mcg-paperclip/ui/src`. Backend: `/opt/mcg-paperclip/server/src`. При первом открытии после переключения нужно жёстко обновить страницу, чтобы загрузился Vite client.

Сохранять изменения в Git следует из `/opt/mcg-paperclip`, публиковать в `origin/mcg`. Автоматического pull и перезаписи локальных правок нет. GitHub Actions не является механизмом обновления этого source runtime: текущие правки действуют через bind mount.

Backend-supervisor отслеживает пути штатного Paperclip dev-runner и ждёт отсутствия активных агентских запусков. Плагины с собственным `dist` требуют своего build/watch; изменения Rust требуют сборки native Runner. Используемый native binary сохранён из рабочего Linux runtime и выбран явно, чтобы не собирать Rust при обычных правках API/UI.

## Проверки переключения

Перед переключением штатный task drain показал `activeRuns=0`, `pendingWakes=0`, `quiescent=true`. Сохранены свежий PostgreSQL custom dump 314790720 байт, архив постоянных файлов 2084570378 байт и Wiki 3434073 байта. Dump проверен через `pg_restore --list` (3024 строки каталога), оба tar завершились с кодом 0. Приватный каталог: `/opt/mcg-preservation/source-mode-20261203T084150Z`.

Проверено сохранение DATABASE_URL, auth/JWT secrets, master key path, public URL, deployment mode/exposure до пересоздания только Paperclip. После переключения health `ok`, режим `authenticated`, тот же доступ к двум компаниям, drain выключен, Vite client присутствует в HTML.

Реальный backend reload проверен изменением mtime файла без изменения кода при отсутствии активных запусков: 19.6 секунды, API и авторизованный доступ восстановились. HTTPS HMR проверен с Mac через публичный домен: соединение установлено, временный CSS-комментарий вызвал `update` (6.5 секунды вместе с SSH), CSS восстановлен побайтно. Серверный прямой HTTPS-тест упёрся в существующий resolve домена на origin без 443, поэтому внешняя проверка выполнена с Mac.

Локально прошли 8 проверок HMR и `server tsc --noEmit`. Первая попытка bind-test получила EPERM в песочнице, повтор с разрешённым loopback прошёл. Первая подготовка Copilot assets обнаружила неполный borrowed directory; он сохранён в private backup, затем штатный installer восстановил проверенное размещение.

В браузере по HTTPS проверена отрисовка формы входа, console errors отсутствуют. Авторизованный доступ к production-данным проверен через API. Запрос без авторизации к API и запрос Vite к private-файлу вне workspace получили 403. Живые AI/MCP задания не запускались. Тесты и сборка Docker image для этого переключения не запускались в Actions.

## Откат

Сохранён прежний image и основной Compose. Для возврата убрать `compose.override.yaml` из каталога Compose, восстановить Nginx из приватного backup и пересоздать только сервис Paperclip основным Compose, затем reload Nginx и health. Предыдущее значение `autoRestartDevServerWhenIdle` находится в `experimental.before.json`. База и постоянные файлы при обычном возврате не удаляются и не заменяются. Восстановление базы требуется только по отдельному решению при изменениях данных/схемы.

Для коммита настройки source runtime используется `[skip ci]`, чтобы не запускать image build во время текущего переключения. Это штатный механизм [GitHub Actions](https://docs.github.com/en/actions/how-tos/manage-workflow-runs/skip-workflow-runs); сами правила workflow не менялись.


## Исправление перезапуска 3 декабря

Проверка роли Manager выявила, что завершение pnpm/tsx wrapper оставляло старый API-процесс. Новая копия выбирала свободный порт, а Nginx продолжал обращаться к старому listener. В режиме `dev:once` supervisor теперь непосредственно запускает Node с `--import tsx` и ожидает завершения самого API-процесса. Это сохраняет штатные idle gates и graceful shutdown Paperclip. Для загрузки изменения supervisor нужен однократный перезапуск source-контейнера после task drain. Новые образы не нужны.


Исправление проверено повторным idle-перезапуском: API PID сменился, порт остался 3100, после перезапуска существует ровно один API-процесс. Штатные task drain и autoRestart восстановлены. Проверка роли Manager через рабочий API и пользовательскую WebSocket-сессию прошла после исправления.
