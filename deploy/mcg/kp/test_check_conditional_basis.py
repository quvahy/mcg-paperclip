#!/usr/bin/env python3
"""Тесты для проверки оснований условных позиций."""

import json
import tempfile
import unittest
from pathlib import Path

from check_conditional_basis import check_conditional_positions


class ConditionalBasisChecks(unittest.TestCase):
    """Проверки для условных позиций."""

    def _create_calc_file(self, items):
        """Вспомогательный метод для создания временного calculation.json."""
        data = {
            'items': items,
            'materials': 10000,
            'total': 10000,
        }
        with tempfile.NamedTemporaryFile(
            mode='w', suffix='.json', delete=False, encoding='utf-8'
        ) as f:
            json.dump(data, f)
            return Path(f.name)

    def test_skirting_with_full_basis_passes(self):
        """Плинтус с полным обоснованием проходит проверку."""
        items = [{
            'type': 'skirting',
            'description': 'Плинтус MaxCR-SK 100x2500',
            'basis_type': 'CLIENT_QUOTE',
            'basis_source': 'Письмо клиента от 2026-11-20',
            'basis_quote': 'Требует плинтуса по периметру помещения',
        }]
        file_path = self._create_calc_file(items)
        try:
            is_valid, errors = check_conditional_positions(file_path)
            self.assertTrue(is_valid)
            self.assertEqual(errors, [])
        finally:
            file_path.unlink()

    def test_skirting_without_basis_fails(self):
        """Плинтус без основания вызывает ошибку."""
        items = [{
            'type': 'skirting',
            'description': 'Плинтус MaxCR-SK 100x2500',
        }]
        file_path = self._create_calc_file(items)
        try:
            is_valid, errors = check_conditional_positions(file_path)
            self.assertFalse(is_valid)
            self.assertEqual(len(errors), 1)
            self.assertIn('плинтус без основания', errors[0])
        finally:
            file_path.unlink()

    def test_skirting_with_partial_basis_fails(self):
        """Плинтус с неполным обоснованием вызывает ошибку."""
        items = [{
            'type': 'skirting',
            'description': 'Плинтус MaxCR-SK 100x2500',
            'basis_type': 'CLIENT_QUOTE',
            # basis_source отсутствует
            # basis_quote отсутствует
        }]
        file_path = self._create_calc_file(items)
        try:
            is_valid, errors = check_conditional_positions(file_path)
            self.assertFalse(is_valid)
            self.assertIn('basis_source', errors[0])
            self.assertIn('basis_quote', errors[0])
        finally:
            file_path.unlink()

    def test_skirting_with_invalid_basis_type_fails(self):
        """Плинтус с неверным типом основания вызывает ошибку."""
        items = [{
            'type': 'skirting',
            'description': 'Плинтус MaxCR-SK 100x2500',
            'basis_type': 'EMPLOYEE_DECISION',  # Неверный тип
            'basis_source': 'Письмо клиента',
            'basis_quote': 'Требует плинтуса',
        }]
        file_path = self._create_calc_file(items)
        try:
            is_valid, errors = check_conditional_positions(file_path)
            self.assertFalse(is_valid)
            self.assertIn('неверный тип основания', errors[0])
            self.assertIn('EMPLOYEE_DECISION', errors[0])
        finally:
            file_path.unlink()

    def test_window_marked_as_conditional_with_basis_passes(self):
        """Окно, отмеченное как условное, с обоснованием проходит проверку."""
        items = [{
            'type': 'window',
            'description': 'Окно смотровое MaxCR-W 1300x1200 распашное',
            'is_conditional': True,
            'basis_type': 'PROJECT_REF',
            'basis_source': 'АР-18, лист 2',
            'basis_quote': 'Окно в помещение управления',
        }]
        file_path = self._create_calc_file(items)
        try:
            is_valid, errors = check_conditional_positions(file_path)
            self.assertTrue(is_valid)
        finally:
            file_path.unlink()

    def test_window_not_marked_as_conditional_passes_even_without_basis(self):
        """Окно, не отмеченное как условное, проходит проверку без обоснования."""
        items = [{
            'type': 'window',
            'description': 'Окно смотровое MaxCR-W 1300x1200 распашное',
            # is_conditional не установлено
        }]
        file_path = self._create_calc_file(items)
        try:
            is_valid, errors = check_conditional_positions(file_path)
            self.assertTrue(is_valid)
        finally:
            file_path.unlink()

    def test_door_marked_as_conditional_without_basis_fails(self):
        """Дверь, отмеченная как условная, без обоснования вызывает ошибку."""
        items = [{
            'type': 'door',
            'description': 'Дверь одностворчатая 900x2100 EI45',
            'is_conditional': True,
            # Отсутствуют поля основания
        }]
        file_path = self._create_calc_file(items)
        try:
            is_valid, errors = check_conditional_positions(file_path)
            self.assertFalse(is_valid)
            self.assertIn('условная позиция без полного основания', errors[0])
        finally:
            file_path.unlink()

    def test_multiple_errors_reported(self):
        """Множественные ошибки все докладываются."""
        items = [
            {
                'type': 'skirting',
                'description': 'Плинтус без основания',
            },
            {
                'type': 'window',
                'description': 'Окно условное без основания',
                'is_conditional': True,
            },
        ]
        file_path = self._create_calc_file(items)
        try:
            is_valid, errors = check_conditional_positions(file_path)
            self.assertFalse(is_valid)
            self.assertEqual(len(errors), 2)
        finally:
            file_path.unlink()

    def test_valid_basis_types_accepted(self):
        """Все допустимые типы основания принимаются."""
        valid_types = ['CLIENT_QUOTE', 'PROJECT_REF', 'STAFF_DECISION', 'METHOD_MANDATORY']
        for basis_type in valid_types:
            items = [{
                'type': 'skirting',
                'description': f'Плинтус {basis_type}',
                'basis_type': basis_type,
                'basis_source': 'Источник',
                'basis_quote': 'Цитата',
            }]
            file_path = self._create_calc_file(items)
            try:
                is_valid, errors = check_conditional_positions(file_path)
                self.assertTrue(is_valid, f'Тип {basis_type} должен приниматься')
            finally:
                file_path.unlink()

    def test_flooring_conditional_checked(self):
        """Нестандартное напольное покрытие, отмеченное как условное, проверяется."""
        items = [{
            'type': 'flooring_nonstandard',
            'description': 'Специальное покрытие',
            'is_conditional': True,
            'basis_type': 'STAFF_DECISION',
            'basis_source': 'Решение инженера',
            'basis_quote': 'По запросу специалиста',
        }]
        file_path = self._create_calc_file(items)
        try:
            is_valid, errors = check_conditional_positions(file_path)
            self.assertTrue(is_valid)
        finally:
            file_path.unlink()

    def test_equipment_conditional_checked(self):
        """Дополнительное оборудование, отмеченное как условное, проверяется."""
        items = [{
            'type': 'equipment_additional',
            'description': 'Душевая система',
            'is_conditional': True,
            'basis_type': 'CLIENT_QUOTE',
            'basis_source': 'Письмо от 2026-11-15',
            'basis_quote': 'Требуется душевая система перед вводом',
        }]
        file_path = self._create_calc_file(items)
        try:
            is_valid, errors = check_conditional_positions(file_path)
            self.assertTrue(is_valid)
        finally:
            file_path.unlink()

    def test_standard_items_not_checked(self):
        """Стандартные позиции (панели, потолок) не требуют обоснования."""
        items = [
            {
                'type': 'panel_gml',
                'description': 'ГМЛ панель MaxCR-GM 50 м²',
                # Без basis_type, basis_source, basis_quote
            },
            {
                'type': 'ceiling',
                'description': 'Потолок Clip-in 100 м²',
                # Без basis_type, basis_source, basis_quote
            },
        ]
        file_path = self._create_calc_file(items)
        try:
            is_valid, errors = check_conditional_positions(file_path)
            self.assertTrue(is_valid)
        finally:
            file_path.unlink()


if __name__ == '__main__':
    unittest.main()
