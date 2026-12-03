# Страница входа MAX CR

Экран входа и регистрации нашего экземпляра использует бренд MAX CR. Название вкладки, заголовки и логотип заменены только в `ui/src/pages/Auth.tsx`; штатные запросы аутентификации, обработка приглашений, возврат после входа и ограничения регистрации сохранены. Общий логотип и загрузчики теперь используют MAX Clean Room, см. `maxcr-global-branding.md`. Облачная форма сохраняет собственный процесс авторизации.

Логотип `ui/src/components/MaxCrLogo.tsx` повторяет композицию предоставленного MAX Clean Room: крупный бирюзовый MAX слева и две строки CLEAN ROOM справа. Используется чёткая SVG-типографика с serif-шрифтом. CLEAN ROOM наследует цвет текста темы; MAX использует бирюзовые токены обеих тем. Растровые варианты генерации не использованы из-за шума по краям букв.

Справа вместо штатной ASCII-анимации показана сгенерированная иллюстрация чистого помещения `ui/src/assets/maxcr/cleanroom.webp`. Исходный референс предоставлен пользователем. Изображение создано встроенным imagegen и сжато в WebP, около 83 КБ. Светлая тема использует более светлую и менее насыщенную обработку, тёмная - более глубокие тени. Градиент связывает иллюстрацию с фоном формы. Изображение декоративное, скрыто от скринридера; на мобильном экране убирается, чтобы сохранить место для входа. Переключатель темы работает через штатный ThemeContext.

## Запрос для иллюстрации

Create a premium architectural illustration/photo for the RIGHT HALF of a dark corporate login page for MAX CLEAN ROOM, specialist cleanroom construction. Reference attached is visual inspiration for cleanroom architecture and cyan palette, not an edit target. Output portrait 2:3 composition, no lettering, no logos, no typography. Dramatic beautiful pristine empty cleanroom corridor, architectural photography meets elegant photorealistic 3D rendering. Cool cyan blue light from long recessed linear ceiling fixtures, charcoal and pale silver precision wall panels, glazed lab doors, immaculate polished dark reflective floor, strong long perspective towards a softly illuminated frosted doorway. Refined restrained cinematic lighting, deep dark navy teal shadows with luminous icy cyan edges, realistic materials, crisp straight architectural lines. Darkest along left edge for blending into charcoal login form, brightest detail in upper-middle and right, gently darkened lower quarter. Minimal, expensive engineering brand aesthetic, no humans, no equipment clutter, no sci-fi spaceship, no neon cyberpunk, no hazy washed out overlay. Full bleed scene, professional high end architectural visualization.

## Проверка

Проверки AuthPage, ThemeToggle и i18n: 60 тестов успешно. TypeScript, token gates и сборка UI прошли. Сборка сохраняет прежние предупреждения Vite о конфигурации и крупных чанках. Оформление проверено в браузере в обеих темах и на мобильной ширине 390 пикселей. Для локального просмотра используются ответы API только внутри браузера; рабочие аккаунты и база данных не меняются.
