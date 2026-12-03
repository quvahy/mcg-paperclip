# Индикатор DEV

Над левой навигацией отображается тонкая оранжевая полоска `DEV`, только если frontend обслуживается Vite в `development` и backend возвращает `devServer.enabled=true` в штатном health API. При production frontend либо production backend полоска отсутствует. `NODE_ENV` не используется: в нашем source runtime он сохраняет значение `production`.

Компонент `ui/src/components/DevModeIndicator.tsx` получает backend-флаг из уже существующего запроса health в Layout. Новых запросов, polling, настроек и backend-изменений нет. Оба Layout, обычный и streamlined, показывают индикатор над sidebar на desktop и mobile. Полоса занимает своё место, не перекрывает заголовок и меню; фон оранжевый, текст тёмный, цвета заданы семантическими токенами в `ui/src/index.css`.

Проверены четыре комбинации frontend/backend: видима только dev/dev. Применено к рабочим исходникам `/opt/mcg-paperclip` через HMR. При сборке обычного production-образа frontend mode `production` автоматически скрывает индикатор.
