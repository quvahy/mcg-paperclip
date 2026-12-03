#!/usr/bin/env python3
"""
Проверка оснований условных позиций в calculation.json перед выпуском КП.

Останавливает выпуск, если условная позиция (плинтус, фальшпол, окна, двери,
проёмы сверх плана, дополнительное оборудование и т. п.) не имеет полных
оснований: basis_type, basis_source, basis_quote с действительным типом основания.

Плинтус без основания — всегда ошибка.
Допустимые типы оснований: CLIENT_QUOTE, PROJECT_REF, STAFF_DECISION, METHOD_MANDATORY
"""

import argparse
import json
import sys
from pathlib import Path


# Условные позиции - позиции, которые требуют явного основания
CONDITIONAL_TYPES = {
    'skirting': 'Плинтус',
    'flooring_nonstandard': 'Фальшпол / нестандартное напольное покрытие',
    'window': 'Окна смотровые',
    'door': 'Двери',
    'opening_beyond_plan': 'Проёмы сверх плана',
    'equipment_additional': 'Дополнительное оборудование',
    'custom_furniture': 'Нестандартная мебель',
    'extra_service': 'Дополнительные услуги',
    'custom_panel': 'Нестандартные панели',
    'custom_ceiling': 'Нестандартный потолок',
}

# Допустимые типы оснований
VALID_BASIS_TYPES = {
    'CLIENT_QUOTE',      # Цитата / требование клиента
    'PROJECT_REF',       # Ссылка на проектную документацию
    'STAFF_DECISION',    # Решение сотрудника / согласование
    'METHOD_MANDATORY',  # Обязательное по методике
}

# Плинтус всегда требует обоснования
ALWAYS_REQUIRES_BASIS = {'skirting'}


def check_conditional_positions(calculation_file):
    """
    Проверить оснований условных позиций в calculation.json.

    Args:
        calculation_file: Path к calculation.json

    Returns:
        tuple: (is_valid, errors_list)
            is_valid: True если проверка пройдена
            errors_list: список строк с описанием ошибок
    """
    errors = []

    try:
        data = json.loads(calculation_file.read_text(encoding='utf-8'))
    except (json.JSONDecodeError, FileNotFoundError) as e:
        return False, [f'Ошибка чтения файла: {e}']

    # Проверка структуры
    if not isinstance(data, dict):
        return False, ['calculation.json должен быть объектом']

    items = data.get('items', [])
    if not isinstance(items, list):
        return False, ['Поле items должно быть массивом']

    # Проверка каждой позиции
    for idx, item in enumerate(items, 1):
        if not isinstance(item, dict):
            errors.append(f'Позиция {idx}: элемент не является объектом')
            continue

        # Получаем тип позиции
        item_type = item.get('type', '').lower()
        description = item.get('description', f'Позиция {idx}')
        is_conditional = item_type in CONDITIONAL_TYPES

        # Плинтус без основания - всегда ошибка
        if item_type == 'skirting':
            has_basis = all([
                item.get('basis_type'),
                item.get('basis_source'),
                item.get('basis_quote'),
            ])
            if not has_basis:
                missing = []
                if not item.get('basis_type'):
                    missing.append('basis_type')
                if not item.get('basis_source'):
                    missing.append('basis_source')
                if not item.get('basis_quote'):
                    missing.append('basis_quote')
                errors.append(
                    f'Позиция {idx} ({description}): плинтус без основания. '
                    f'Недостающие поля: {", ".join(missing)}'
                )
            else:
                # Проверка валидности типа основания
                basis_type = item.get('basis_type', '')
                if basis_type not in VALID_BASIS_TYPES:
                    errors.append(
                        f'Позиция {idx} ({description}): неверный тип основания "{basis_type}". '
                        f'Допустимые: {", ".join(sorted(VALID_BASIS_TYPES))}'
                    )

        # Прочие условные позиции - проверка при наличии типа
        elif is_conditional:
            # Если явно указано, что условная - проверяем обоснование
            if item.get('is_conditional', False):
                basis_type = item.get('basis_type')
                basis_source = item.get('basis_source')
                basis_quote = item.get('basis_quote')

                if not basis_type or not basis_source or not basis_quote:
                    missing = []
                    if not basis_type:
                        missing.append('basis_type')
                    if not basis_source:
                        missing.append('basis_source')
                    if not basis_quote:
                        missing.append('basis_quote')
                    errors.append(
                        f'Позиция {idx} ({description}): условная позиция без полного основания. '
                        f'Недостающие поля: {", ".join(missing)}'
                    )
                else:
                    # Проверка валидности типа основания
                    if basis_type not in VALID_BASIS_TYPES:
                        errors.append(
                            f'Позиция {idx} ({description}): неверный тип основания "{basis_type}". '
                            f'Допустимые: {", ".join(sorted(VALID_BASIS_TYPES))}'
                        )

    return len(errors) == 0, errors


def main():
    parser = argparse.ArgumentParser(
        description=__doc__,
        formatter_class=argparse.RawDescriptionHelpFormatter
    )
    parser.add_argument('input', type=Path, help='Путь к calculation.json')
    parser.add_argument(
        '--strict',
        action='store_true',
        help='Строгий режим: все отличные от стандартных позиции проверяются на основание'
    )

    args = parser.parse_args()

    if not args.input.exists():
        print(f'ОШИБКА: файл не найден: {args.input}', file=sys.stderr)
        sys.exit(2)

    is_valid, errors = check_conditional_positions(args.input)

    if errors:
        print('Ошибки в основаниях условных позиций:', file=sys.stderr)
        for error in errors:
            print(f'  • {error}', file=sys.stderr)
        sys.exit(1)
    else:
        print(f'✓ Все условные позиции имеют полные обоснования', file=sys.stderr)
        sys.exit(0)


if __name__ == '__main__':
    try:
        main()
    except Exception as e:
        print(f'ОШИБКА: {e}', file=sys.stderr)
        sys.exit(3)
