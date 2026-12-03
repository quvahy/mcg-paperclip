# Сборка и перенос MCG

Корневой Dockerfile собирает сервер, UI, Wiki и согласованный Rust Runner из этой ветки. В runtime добавлены LibreOffice, Poppler, unzip, Liberation, MarkItDown и совместимый bubblewrap из Codex. Цепочка старых Dockerfile/string patches не используется для сборки нашего Paperclip.

Для новой сборки передаётся действительный полный SHA коммита в `PAPERCLIP_BUILD_COMMIT`. Он нужен для build stamp и provider pack. Локальная сборка без SHA не является квалификацией remote provider pack. Исходный Dockerfile сохраняет штатные upstream CLI toolchains; их отдельная фиксация и публикация образа относятся к настройке release pipeline.

## Подготовка окружения

Используются Node 24.11 или новее, pnpm 9.15.4 и Rust из `packages/paperclip-runner/rust-toolchain.toml`. Перед проверками нужно установить зависимости и собрать Plugin SDK. Wiki явно объявляет уже используемый React как dev dependency, поскольку auto-install-peers отключён.

Сохраняется upstream-политика lockfile: его обновляет CI, изменения manifests проверяются с разрешением зависимостей. Локально используется обычный `pnpm install`, а Dockerfile создаёт свой lock в приватном build tree перед frozen install. Начальный перенос не коммитит локально пересозданный lockfile. При настройке CI fork этот шаг нужно сохранить и для ветки `mcg`.

Для выпуска проверяются серверные регрессии, контракты и Rust Runner, UI, Wiki, JSONL, Sheets и генератор КП. Полная проверка fork отдельно фиксируется в [verification.md](verification.md). Отсутствие ошибок компиляции не заменяет реальные Studio/MCP/provider-сценарии после установки.

## Сборка в GitHub Actions

Push в `mcg` собирает и публикует только production image, без тестов и деплоя. Настройки кеша, теги и состав сборки описаны в [image-build.md](image-build.md).

## Следующий deployment

1. Собрать и проверить образ из конкретного коммита `mcg`, сохранить его digest.
2. Сохранить свежие согласованные копии баз и постоянных файлов.
3. Оставить существующие `/opt/paperclip/data`, Wiki, Seafile, master key, подключения и рабочие конфигурации.
4. Заменить ссылку на образ в server-owned Compose. Не собирать через оставшийся там старый `Dockerfile.chat-task-delegation`.
5. Удалить mounts двух старых `hotfix-upload/service` файлов: их реализация уже в новом образе, mounts перекроют её.
6. Проверить health, новые Codex/Claude-сессии, Studio output, Wiki, Seafile, MarkItDown, Sheets и загрузку файлов до первого запуска.

На текущем этапе эти действия на продакшене не выполняются. Workflow, назначения, credentials, ключи, документы клиентов и приватные архивы не копируются в Git. Дальнейшее применение upstream выполняется отдельным PR с проверками.

В `deploy/mcg/compose.mcg.yaml` сохранён безопасный для Git override: он принимает выбранный образ, сохраняет текущую открытую регистрацию и флаг выключенных плановых backups, удаляет старую сборку и заменяет hotfix mounts только тремя существующими постоянными mounts. Остальные env, секреты, сервисы и сети наследуются из базового Compose. Merge проверяется тестом без запуска контейнеров. Сам override на сервер не применялся.

Текущий рабочий запуск из редактируемых исходников описан в [source-runtime.md](source-runtime.md). Для него используется существующая runtime-среда, выпуск нового production image отложен.
