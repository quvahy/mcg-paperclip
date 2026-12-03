import copy
from decimal import Decimal
import unittest
from generate_kp import calculate, fmt, price_rows, PRICE_SHEET_ID

class Calculations(unittest.TestCase):
    def setUp(self):
        self.prices={3:{'A':'Панель','B':'м²','C':'10','D':1890}}
        self.data={'number':'TEST','customer':'Проверочный объект','pricing':{'money_decimals':0,'price_basis':'unconfirmed'},'items':[{'price_row':3,'quantity':'15,12','quantity_source':'План, лист 1','group':'Стеновые гипсометаллические панели MaxCR-GM и сопутствующие изделия'}]}
    def test_google_ranges_keep_real_sheet_row_numbers(self):
        response = {'spreadsheetId': PRICE_SHEET_ID, 'valueRanges': [
            {'range': "'Лист1'!A1:D1", 'majorDimension': 'ROWS',
             'values': [['Название', 'Единицы', 'Закупка', 'Продажа']]},
            {'range': "'Лист1'!A3:D3", 'majorDimension': 'ROWS',
             'values': [['Панель', 'м²', 10, 1890]]},
        ]}
        result = calculate(self.data, price_rows(response))
        self.assertEqual(result['items'][0]['price'], Decimal('1890.00'))
        self.assertTrue(result['items'][0]['source'].endswith('&range=D3'))
        response['spreadsheetId'] = 'other'
        with self.assertRaisesRegex(ValueError, 'прайса MCG'):
            price_rows(response)

    def test_text_sale_price_is_not_accepted_as_numeric(self):
        self.prices[3]['D'] = '1890'
        result = calculate(self.data, self.prices)
        self.assertEqual(result['items'][0]['price'], Decimal('0.00'))
        self.assertEqual(result['items'][0]['amount'], Decimal('0'))

    def test_sale_price_and_rounding(self):
        result=calculate(self.data,self.prices)
        self.assertEqual(result['materials'],Decimal('28577'))
        self.assertEqual(result['items'][0]['price'],Decimal('1890.00'))
    def test_no_purchase_price_fallback(self):
        self.prices[3]['D']=None
        result=calculate(self.data,self.prices)
        self.assertEqual(result['items'][0]['price'],Decimal('0.00'))
        self.assertEqual(result['total'],Decimal('0'))
    def test_delivery_row_added_last_with_zero(self):
        result=calculate(self.data,self.prices)
        self.assertEqual(result['charges'][-1]['name'],'Доставка до объекта')
        self.assertEqual(result['charges'][-1]['amount'],Decimal('0'))
    def test_delivery_moved_last(self):
        self.data['charges']=[{'name':'Доставка до объекта','amount':'500','approval_source':'Сотрудник'},{'name':'Монтаж','amount':'100','approval_source':'Сотрудник'}]
        names=[c['name'] for c in calculate(self.data,self.prices)['charges']]
        self.assertEqual(names,['Монтаж','Доставка до объекта'])
    def test_unknown_group_rejected(self):
        self.data['items'][0]['group']='Панели'
        with self.assertRaisesRegex(ValueError,'не из списка'):calculate(self.data,self.prices)
    def test_groups_sorted_by_reference_order(self):
        second=copy.deepcopy(self.data['items'][0]);second['group']='Двери MaxCR для чистых помещений'
        first=copy.deepcopy(self.data['items'][0])
        self.data['items']=[second,first]
        groups=[i['group'] for i in calculate(self.data,self.prices)['items']]
        self.assertEqual(groups,['Стеновые гипсометаллические панели MaxCR-GM и сопутствующие изделия','Двери MaxCR для чистых помещений'])
    def test_no_unknown_unit(self):
        self.data['items'][0]['unit']='шт'
        with self.assertRaisesRegex(ValueError,'Единица'):calculate(self.data,self.prices)
    def test_no_unapproved_variation(self):
        self.data['items'][0]['description']='Другая панель'
        with self.assertRaisesRegex(ValueError,'variation_approval'):calculate(self.data,self.prices)
    def test_no_negative_quantity(self):
        self.data['items'][0]['quantity']='-1'
        with self.assertRaisesRegex(ValueError,'положительным'):calculate(self.data,self.prices)
    def test_zero_quantity_rejected_without_flag(self):
        self.data['items'][0]['quantity']='0'
        with self.assertRaisesRegex(ValueError,'положительным'):calculate(self.data,self.prices)
    def test_zero_quantity_accepted_with_allow_zero_flag(self):
        self.data['items'][0]['quantity']='0'
        self.data['items'][0]['allow_zero']=True
        result=calculate(self.data,self.prices)
        self.assertEqual(result['items'][0]['quantity'],Decimal('0'))
        self.assertEqual(result['items'][0]['price'],Decimal('0.00'))
        self.assertEqual(result['items'][0]['amount'],Decimal('0'))
        self.assertEqual(result['materials'],Decimal('0'))
    def test_allow_zero_requires_zero_quantity(self):
        self.data['items'][0]['quantity']='5'
        self.data['items'][0]['allow_zero']=True
        with self.assertRaisesRegex(ValueError,'allow_zero.*ровно 0'):calculate(self.data,self.prices)
    def test_allow_zero_source_text(self):
        self.data['items'][0]['quantity']='0'
        self.data['items'][0]['allow_zero']=True
        result=calculate(self.data,self.prices)
        self.assertIn('нулевая позиция',result['items'][0]['source'])
        self.assertNotIn('range=D',result['items'][0]['source'])
    def test_price_pending_positive_qty_zero_price(self):
        it=self.data['items'][0]
        it.update({'price_pending':True,'quantity':'2','description':'Бокс','unit':'шт'})
        result=calculate(self.data,self.prices)
        self.assertEqual(result['items'][0]['price'],Decimal('0.00'))
        self.assertEqual(result['items'][0]['amount'],Decimal('0'))
        self.assertNotIn('range=D',result['items'][0]['source'])
    def test_price_pending_requires_description_and_unit(self):
        self.data['items'][0]['price_pending']=True
        self.data['items'][0].pop('description',None)
        with self.assertRaisesRegex(ValueError,'price_pending'):calculate(self.data,self.prices)
    def test_price_pending_rejects_zero_qty(self):
        it=self.data['items'][0]
        it.update({'price_pending':True,'quantity':'0','description':'Бокс','unit':'шт'})
        with self.assertRaisesRegex(ValueError,'положительным'):calculate(self.data,self.prices)
    def test_no_nonfinite(self):
        self.data['items'][0]['quantity']='NaN'
        with self.assertRaisesRegex(ValueError,'конечным'):calculate(self.data,self.prices)
    def test_service_notes_forbidden_in_client_text(self):
        d=copy.deepcopy(self.data);d['items'][0]['description']='Панель (цена в прайсе отсутствует)';d['items'][0]['variation_approval']='ok'
        with self.assertRaisesRegex(ValueError,'служебные пометки'):
            calculate(d,self.prices)
    def test_price_name_mismatch_stops(self):
        d=copy.deepcopy(self.data);d['items'][0]['price_name']='Другое изделие'
        with self.assertRaisesRegex(ValueError,'price_name'):
            calculate(d,self.prices)
    def test_price_name_match_ok(self):
        d=copy.deepcopy(self.data);d['items'][0]['price_name']='Панель'
        calculate(d,self.prices)
    def test_rubles_rounding_line_matches(self):
        p={3:{'A':'Панель','B':'м²','C':'1','D':99.5}}
        d=copy.deepcopy(self.data);d['items'][0]['quantity']='3'
        r=calculate(d,p)
        self.assertEqual(r['items'][0]['price']*3,r['items'][0]['amount'])
    def test_only_one_delivery_line(self):
        d=copy.deepcopy(self.data);d['charges']=[{'name':'Доставка до объекта','amount':500,'approval_source':'a'},{'name':'Доставка','amount':700,'approval_source':'b'}]
        with self.assertRaisesRegex(ValueError,'Доставка'):
            calculate(d,self.prices)
    def test_release_requires_tax_confirmation(self):
        with self.assertRaisesRegex(ValueError,'налоговые'):calculate(self.data,self.prices,True)
    def test_release_requires_approvals(self):
        self.data['pricing'].update(price_basis='includes_vat',vat_rate='0')
        with self.assertRaisesRegex(ValueError,'quantity_approval'):calculate(self.data,self.prices,True)
    def test_tax_added_only_for_explicit_net_basis(self):
        self.prices[3]['D']=100
        self.data['items'][0]['quantity']='2'
        self.data['pricing'].update(price_basis='excludes_vat',vat_rate='10')
        self.assertEqual(calculate(self.data,self.prices)['total'],Decimal('220'))
        self.data['pricing']['price_basis']='includes_vat'
        self.assertEqual(calculate(self.data,self.prices)['total'],Decimal('200'))
    def test_total_sums_rounded_lines_and_charges(self):
        self.data['items'].append(copy.deepcopy(self.data['items'][0]))
        self.data['charges']=[{'name':'Доставка','amount':'1000','approval_source':'Ответ менеджера'}]
        self.assertEqual(calculate(self.data,self.prices)['total'],Decimal('58154'))
    def test_money_format(self):
        self.assertEqual(fmt('1234.5',2),'1\xa0234,50')

if __name__=='__main__':unittest.main()
