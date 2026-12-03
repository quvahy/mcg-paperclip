# Runner и ACPX

Runner сохраняет существующие контракты Paperclip: полномочия запуска, sandbox, проверку модели, завершение через штатные инструменты и сохранение результата.

| Изменение | Владелец |
| --- | --- |
| Определение glibc через `process.report`, чтобы выбрать подходящий Runner | `server/src/lib/agent-runner-platform.ts` |
| Разные пространства call IDs для повторно открытых ACPX-сессий | `packages/paperclip-runner/src/cli/acpx-runtime-sidecar.ts` |
| Чтение JSONL по LF, без разрыва на U+2028 и U+2029 | JSONL readers в `packages/shared` и Runner, plugin worker manager |
| Передача аргументов инструментов целиком до 480 КиБ | ACPX sidecar |
| Журнал принятия и отправки хода до запроса к провайдеру | ACPX runtime adapter, dispatch journal и Rust Runner |
| Завершение закрытой сессии с `native_provider_session_closed` | Native session executor |
| Карантин только затронутой задачи или сессии | Native session runtime |
| Полный финальный текст в пределах кадра, восстановление из потока | Provider events, Codex notifications и heartbeat run summary |
| Разделение длинного ответа на сообщения до 3500 единиц UTF-16 | `server/src/services/issues.ts` |
| Информационные сообщения восстановления и точные правила завершения | Native execution driver, runtime prompts и completion contract |

Изменения Rust, sidecar и их TypeScript/Rust generated contracts должны собираться вместе. Одна замена server bundle не обновляет Rust Runner. Схема sidecar остаётся источником generated-контрактов.

## Журнал открытия сессии

При отказе `session.open` sidecar добавляет NDJSON-запись в `PAPERCLIP_HOME/instances/PAPERCLIP_INSTANCE_ID/runtime/paperclip-runner/acpx-session-errors.ndjson`. Значения по умолчанию совпадают с продакшеном: `/paperclip` и `default`.

Запись содержит время, идентификатор сессии, устойчивую категорию ошибки, сообщение, причину и краткий stderr. Диагностика маскирует секреты, ограничивает поля, создаёт файл с правами `0600` и не следует symlink. Отказ записи не заменяет исходную ошибку запуска. Срок хранения этого файла отдельно не автоматизирован.

На сервере это поведение добавлялось заменой текста собранного CJS. В ветке `mcg` реализация находится в `acpx-sidecar-input.ts` и вызывается из исходного обработчика ошибки. Патч собранного файла после сборки больше не нужен.

## Размер инструкций

Перенесено фактическое поведение `mcg.40`: отдельные проверки 32 КиБ в runtime sandbox и 256 КиБ в runtime host сняты. Проверки типа, NUL, рамок транспорта, полномочий и размера среды процесса сохраняются. Это не означает неограниченный размер запроса. Старое описание лимита 64 КиБ относится к прежнему образу.

Приёмка включает sidecar, runtime host/sandbox, нормализацию call IDs, delivery journal, контракты завершения и Rust-тесты. Успешные unit tests не подтверждают работу реального провайдера или Linux sandbox после деплоя.
