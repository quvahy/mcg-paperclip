# Проверка переноса

Проверено 3 декабря 2026 года на macOS ARM64, Node 26.13.1, pnpm 9.15.4 и Rust 1.97.1 из toolchain проекта. База ветки: `d69631b01b9c658f80bf8bed389863dce82643e1`, перенос из `mcg-paperclip:2026.1106.0-mcg.40`.

## Результаты

| Проверка | Результат |
| --- | --- |
| `pnpm build` | Все workspace packages собраны, включая Rust Runner, server, UI, Wiki и CLI |
| `pnpm -r typecheck` | Успешно, включая Rust format и cargo check |
| `pnpm --filter @paperclipai/server build:runtime` | Успешно; синтаксис entrypoint и маркеры перенесённой логики в runtime/sidecar проверены |
| Серверные регрессии | 17 файлов, 1151 тест прошёл |
| Runner TypeScript | 13 файлов, 656 тестов прошли |
| Rust dispatch journal, final reply, ACPX backend | 1 + 1 + 28 тестов прошли |
| Wiki | 102 Vitest и 1 Node regression прошли |
| UI NewIssueDialog | 86 тестов прошли |
| Shared JSONL | 7 тестов прошли |
| Sheets | 4 теста прошли |
| Генератор КП и условный базис | 41 тест прошёл |
| Compose override | 1 тест merge-конфигурации прошёл без запуска контейнеров |
| `pnpm check:token-gates` | Успешно |
| Python, shell, Node deployment sources | Проверки синтаксиса прошли |
| Seafile origin patch | Применён к точному архивному исходнику во временном каталоге, результат проверен |
| Source provenance | Все 76 SHA-256 совпадают с текущими файлами; исходные production hashes сохранены отдельно |
| Git diff и проверка состава | Whitespace чистый; приватные архивы, документы клиентов и ключи не добавлены |

Проверены файловая запись и маскирование session-open diagnostics, отказ следования symlink, пространство call IDs, увеличенные инструкции при сохранении NUL/transport/environment ограничений, dot filenames и приоритет glibc из Node report. Совпадения credential-like шаблонов при проверке состава относятся к существующим upstream fixtures тестов маскирования.

## Исправления при восстановлении сборки

Восстановлены отсутствовавший value import `WorkspaceBusyDeferral`, тип Node process report и React dev dependency Wiki. Обновлены fixtures пространства call IDs, protocol guard и пустых Wiki-каталогов; добавлены регрессии, проверки не отключались. Rust приведён к формату закреплённого toolchain. Пустой локальный каталог Copilot assets пересоздан штатным установщиком без изменения pins и verifier.

Lockfile оставлен upstream-версии согласно политике репозитория. Установка зависимостей и будущий CI должны учитывать manifests, как описано в [build-and-migration.md](build-and-migration.md).

## Ограничения

Сборка сохраняет четыре предупреждения в неизменённых Rust-файлах и предупреждение UI о размере chunks. Успех сборки не означает отсутствие предупреждений.

Полный набор тестов всего upstream, browser E2E, реальные Codex/Claude/MCP-сценарии и Linux Docker image не запускались. Docker daemon локально не работал; Compose проверялся только как конфигурация. Это проверка переноса исходников, а не приёмка production release.

Продакшен не обновлялся и не перезапускался. Базы, master key, секреты, клиентские файлы и настройки Paperclip Workflow остаются в постоянном серверном состоянии. CI/CD и выпуск образа из конкретного commit SHA являются следующим этапом.
