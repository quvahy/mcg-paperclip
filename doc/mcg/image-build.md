# Сборка образа MCG

Каждый push в `mcg` запускает `.github/workflows/mcg-image.yml`. Один job собирает `production` из корневого Dockerfile для `linux/amd64` и публикует:

- `ghcr.io/quvahy/mcg-paperclip:mcg`, последний успешный образ ветки;
- `ghcr.io/quvahy/mcg-paperclip:sha-<полный SHA>`, образ конкретного коммита.

Архитектура сервера проверена через `ssh mcg-ai uname -m`: `x86_64`. ARM, QEMU, cloud plugins, отдельные agent images, npm release и deployment не запускаются. Следующий push отменяет устаревшую сборку этой ветки. При сбое публикации нужно использовать подтверждённый SHA/digest, поскольку тег `mcg` остаётся от последней успешной сборки.

## Что собирается

Dockerfile использует `server build:image`: компиляция TypeScript Runner, sidecar entrypoints, release Rust binary и сервера с runtime bundle. UI, Plugin SDK и Wiki собираются отдельно существующими командами Dockerfile. Профили/контракты и зависимости runtime проверяются как часть сборки; Vitest, cargo test, browser tests, replay goldens и eval suites не запускаются. Обычный `server build` сохраняет полную upstream-подготовку Runner для разработки.

Передаётся полный commit SHA для UI/server build stamp и provider pack. В runtime остаются текущие инструменты AI, MarkItDown и LibreOffice. Нужные данные, секреты и внешние сервисы в образ не включаются.

## Кеш

BuildKit сохраняет все промежуточные слои в `ghcr.io/quvahy/mcg-paperclip:buildcache-amd64` с `mode=max`. Сохраняются слои pnpm dependencies, Rust toolchain, cargo-chef dependencies, native binary и runtime tools. Не требуется отдельная установка pnpm/Node на runner. Dockerfile разрешает manifest changes внутри build tree перед frozen install, не меняя repository lockfile.

При изменении UI/server исходников неизменённые Rust-входы используют отдельный кеш слоя Runner. CLI tools обновляются при смене ISO-недели. Первый запуск холодный, последующие используют опубликованный кеш. Отмена сборки до экспорта кеша не сохраняет её новые слои.

Авторизация GHCR использует штатный `GITHUB_TOKEN` с `contents: read`, `packages: write`, без личных токенов в secrets. Исходный код checkout ограничен одним коммитом. На runner освобождается место от неиспользуемых SDK; host Docker build outputs и приватные данные исключены контекстом. Docker build record не загружается отдельным артефактом.

Workflow только публикует образ. Сервер не подключается к Actions, контейнеры и базы не меняются. Для последующего rollout выбирается конкретный SHA/digest по инструкции [build-and-migration.md](build-and-migration.md).
