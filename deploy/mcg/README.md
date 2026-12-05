# Deployment-код MCG

Этот каталог хранит код существующих сервисов. Основной Paperclip собирается корневым Dockerfile из исходников ветки `mcg`, с целью `production`. Старые string patches к Paperclip повторно не применяются.

| Каталог или файл | Назначение | Рабочее размещение |
| --- | --- | --- |
| `google-sheets` | MCP v3, совместимый старый entrypoint, тесты и серверные wrappers | `/paperclip/tools/mcg-google-sheets` |
| `kp` | Генератор, проверка условных оснований, чтение Google-прайса и тесты | `/paperclip/templates/kp` |
| `semantic-search` | Индексатор Wiki для Meilisearch | `/opt/paperclip/semantic-search` |
| `markitdown` | Отдельный read-only MCP-конвертер | Docker Compose service `markitdown` |
| `seafile` | Наш patch file-server origin и надстройка образа MCP | Отдельный Seafile MCP |
| `security` | AppArmor/seccomp и проверка совместимого bubblewrap | Хост и Compose Paperclip |
| `codexbar` | API/страница лимитов Claude и systemd socket | Хост и Nginx |
| `harness` | Только правило русского языка для Codex и Claude | Постоянный `PAPERCLIP_HOME` |
| `nginx.conf` | Текущие маршруты Paperclip, Seafile, MCP и Claude usage | `/opt/paperclip/nginx.conf` |
| `compose.mcg.yaml` | Override для проверенного образа: сохраняет текущие флаги и данные, убирает старый build и hotfix mounts | Поверх server-owned Compose |
| `systemd` | Действующие units общего mount клиентских файлов | Хост |

`google-sheets/generate-kp-live.sh` является хостовой командой и не исполняется из контейнера. Он передаёт Google-учётку через stdin действующему контейнеру, затем запускает генератор. JSON-ключи остаются вне Git. `kp/read_google_prices.mjs` и шаблон DOCX должны находиться в постоянном каталоге вместе с генератором.

Производственный базовый Compose, env, rclone credentials, master key, токены и данные хранятся отдельно. Override использует `MCG_PAPERCLIP_IMAGE` и требует Compose с поддержкой `!reset` и `!override`. Он не заменяет базовую конфигурацию и не устанавливается автоматически. Тест `compose.test.mjs` проверяет merge без запуска Docker-контейнеров. Он не включает включение CI/CD, переключение образа, смену сетей или миграцию данных.

Существующие systemd units и скрипты настройки можно проверить и перенести при отдельной подготовке deployment. Их наличие в репозитории не означает, что они установлены или перезапущены на сервере.

Режимами управляет `runtime.py`, установленный на хост как `/opt/paperclip/mcg-runtime`. Применяются текущие Compose templates, immutable image и штатный task drain. Подробности: [runtime-modes](../../doc/mcg/runtime-modes.md).

Короткая хостовая команда `mcg` ссылается на тот же runtime.py: `mcg dev`, `mcg prod`, `mcg prod <полный SHA>` и `mcg status`. Dev-push сохраняет код без сборки image; выпуск запускается тегом mcg-prod-*. Summary успешной сборки содержит команду установки по digest. Полный цикл, синхронизация серверного коммита и условия переключения описаны в runtime-modes.
