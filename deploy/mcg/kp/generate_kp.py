#!/usr/bin/env python3
"""Fill the retained MAX Clean Room template and calculate sale totals."""
import argparse
from collections import OrderedDict
from copy import deepcopy
from datetime import date
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP
import hashlib
import json
from pathlib import Path
import re
import shutil
import subprocess
import sys
import tempfile
from xml.dom import minidom
from zipfile import ZipFile, ZIP_DEFLATED

BASE=Path(__file__).resolve().parent
W='http://schemas.openxmlformats.org/wordprocessingml/2006/main'
PRICE_SHEET_ID = '1QW5KsSjyOE8cyI2Vd7AYB1HwuFZmlCswzqHY1iFC3A4'
PRICE_SHEET = 'Лист1'
PRICE_URL = f'https://docs.google.com/spreadsheets/d/{PRICE_SHEET_ID}/edit#gid=0'
PRICE_COLUMNS = ('Название', 'Единицы', 'Закупка', 'Продажа')
# Порядок и точные названия групп (решение сотрудника от 24.11.2026, 90_Выпуск_КП.md п. 14.0)
GROUPS=[
 ('Стеновые гипсометаллические панели MaxCR-GM и сопутствующие изделия',),
 ('Сэндвич-панели бескаркасные MaxCR-S3 и сопутствующие изделия',),
 ('Герметичный кассетный потолок серии MaxCR-Clip-in','Тавровый потолок серии MaxCR-S3'),
 ('Герметичные светильники для чистых помещений MaxCR-Light',),
 ('Напольное покрытие MaxCR-Floor',),
 ('Система скругляющих и обрамляющих профилей серии MaxCR-FS',),
 ('Воздухотехника MaxCR-Air',),
 ('Двери MaxCR для чистых помещений',),
 ('Окна смотровые MaxCR-W для чистых помещений',),
 ('Расходные материалы',),
 ('Оборудование MaxCR для чистых помещений',),
]
GROUP_RANK={name:i for i,names in enumerate(GROUPS) for name in names}
DELIVERY_NAME='Доставка до объекта'

MONTHS=['января','февраля','марта','апреля','мая','июня','июля','августа','сентября','октября','ноября','декабря']

def require(value,message):
    if not value: raise ValueError(message)

def number(value):
    require(not isinstance(value,bool),'Логическое значение вместо числа')
    try: result=Decimal(str(value).replace('\xa0','').replace(' ','').replace(',','.'))
    except InvalidOperation: raise ValueError(f'Некорректное число: {value!r}')
    require(result.is_finite(),'Число должно быть конечным')
    return result

def fmt(value,places=None):
    x=number(value)
    if places is not None:x=x.quantize(Decimal(1).scaleb(-places),rounding=ROUND_HALF_UP)
    text=format(x,'f')
    if places is None and '.' in text:text=text.rstrip('0').rstrip('.')
    whole,sep,fraction=text.partition('.')
    whole=format(int(whole),',').replace(',','\xa0')
    return whole+(','+fraction if sep else '')

# Вводные абзацы, преимущества, условия и приложения выводятся дословно (тире не заменяются), решение сотрудника от 24.11.2026 и 25.11.2026
VERBATIM_TOKENS=('INTRO_','BENEFIT_','TERM_','APPENDIX_')

def clean(text):
    return str(text).replace('\u2014','-').replace('\u2013','-').replace('--','-')

def price_rows(response):
    require(isinstance(response, dict) and response.get('spreadsheetId') == PRICE_SHEET_ID,
            'Ожидается ответ Google Sheets MCP для прайса MCG')
    ranges = response.get('valueRanges')
    require(isinstance(ranges, list) and ranges, 'Google Sheets не вернул диапазоны')
    result = {}
    for block in ranges:
        require(isinstance(block, dict) and block.get('majorDimension') == 'ROWS',
                'Ожидаются строки Google Sheets')
        match = re.fullmatch(r"(?:'Лист1'|Лист1)!A([1-9][0-9]*)?:D([1-9][0-9]*)?", block.get('range', ''))
        require(match is not None, 'Ожидаются столбцы A:D листа Лист1')
        first_row = int(match.group(1) or '1')
        last_row = int(match.group(2)) if match.group(2) else None
        values = block.get('values', [])
        require(isinstance(values, list) and (last_row is None or first_row + len(values) - 1 <= last_row),
                'Строки выходят за пределы диапазона')
        for row_number, values_row in enumerate(values, start=first_row):
            require(isinstance(values_row, list) and len(values_row) <= 4 and row_number not in result,
                    'Некорректные или повторяющиеся строки прайса')
            result[row_number] = dict(zip('ABCD', values_row))
    require(tuple(result.get(1, {}).get(column) for column in 'ABCD') == PRICE_COLUMNS,
            'Изменились заголовки прайса, нужна проверка структуры')
    return result

FORBIDDEN_CLIENT_TEXT=('цена в прайсе','отсутств','цена уточня','уточняется','price_pending','не оценен','неоценен','требует уточнен','требует подтвержд','цена 0','специалист добавит','черновик','todo','tbd')
def check_client_text(text,where):
    low=str(text).lower()
    for bad in FORBIDDEN_CLIENT_TEXT:
        require(bad not in low,f'{where}: в клиентском КП нельзя служебные пометки («{bad}»): {text}')

def calculate(data,prices,release=False):
    require(isinstance(data.get('number'),str) and data['number'].strip(),'Не указан номер КП')
    require(isinstance(data.get('customer'),str) and data['customer'].strip(),'Не указан заказчик')
    pricing=data['pricing'];places=pricing['money_decimals']
    require(places in (0,2),'money_decimals должен быть 0 или 2')
    basis=pricing['price_basis']
    require(basis in ('includes_vat','excludes_vat','no_vat','unconfirmed'),'Неизвестный price_basis')
    require(not release or basis!='unconfirmed','Для выпуска подтвердите налоговые условия')
    if release:
        for key in ['quantity_approval','price_approval','terms_approval','brand_approval']:
            require(data.get(key),'Не хватает подтверждения: '+key)
        require(not data.get('open_questions'),'Есть незакрытые вопросы')
        require(data.get('signer') and all(data['signer'].get(k) for k in ('name','role','phone','email')),'Не заполнен подписант')
        require(data.get('terms') and all(data['terms']),'Не заполнены коммерческие условия')
    rate=number(pricing.get('vat_rate',0))
    require(0<=rate<=100,'Некорректная ставка налога')
    require(basis not in ('includes_vat','excludes_vat') or 'vat_rate' in pricing,'Укажите подтверждённую ставку налога')
    require(basis!='no_vat' or rate==0,'Без НДС несовместимо с ненулевой ставкой')
    quantum=Decimal(1).scaleb(-places)
    items=[]
    require(data.get('items'),'Нет позиций для расчёта')
    for item in data['items']:
        is_fixed_price=item.get('fixed_unit_price') is not None
        if is_fixed_price:
            require(item.get('fixed_price_basis'),'При fixed_unit_price обязательно fixed_price_basis (источник цены)')
            require(item.get('description') and item.get('unit'),'При fixed_unit_price обязательны description и unit')
            unit_price=number(item['fixed_unit_price']).quantize(Decimal('.01') if places==2 else Decimal('1'),rounding=ROUND_HALF_UP)
            require(unit_price>=0,'Отрицательная фиксированная цена')
            source={'A':item['description'],'B':item['unit']}
            row=None
            pending=False
        else:
            row=item.get('price_row') if item.get('price_pending') else item['price_row'];require(item.get('price_pending') or (type(row) is int and row>1),'price_row должен быть номером строки')
            source=prices.get(row,{})
            pending=bool(item.get('price_pending'))
            if not pending and not item.get('allow_zero') and source.get('A') and source.get('B') and type(source.get('D')) not in (int,Decimal,float):
                pending=True  # строка прайса есть, но D пуста: позиция остаётся в КП с ценой 0 (Вики-70 §3.1, Вики-90 п. 14.0.1)
            if pending:
                require(not item.get('allow_zero'),'price_pending несовместим с allow_zero')
                if item.get('price_pending'):
                    require(item.get('description') and item.get('unit'),'При price_pending обязательны description и unit')
                    source={'A':item['description'],'B':item['unit']}
            require(source.get('A') and source.get('B'),f'В строке {row} нет изделия или единицы')
            qty=number(item['quantity'])
            if pending:
                require(qty>0,'Количество должно быть положительным')
                unit_price=Decimal('0.00')
            elif item.get('allow_zero'):
                require(qty==0,'При allow_zero количество должно быть ровно 0')
                unit_price=Decimal('0.00')
            else:
                require(qty>0,'Количество должно быть положительным')
                require(type(source.get('D')) in (int, Decimal, float),
                        f'{PRICE_SHEET}!D{row}: нет цены продажи, запросите цену')
                unit_price=number(source['D']).quantize(Decimal('.01'),rounding=ROUND_HALF_UP)
                require(unit_price>=0,f'Отрицательная цена продажи в D{row}')
        qty=number(item['quantity'])
        require(item.get('quantity_source'),'Нет источника количества')
        require(item.get('group'),'Нет группы позиции')
        require(item['group'] in GROUP_RANK,'Группа «'+str(item['group'])+'» не из списка 90_Выпуск_КП.md п. 14.0, используйте точное название')
        description=item.get('description') or source['A']
        check_client_text(description,'Описание позиции')
        require(not item.get('description') or description==source['A'] or item.get('variation_approval'),'Описание отличается от прайса, требуется variation_approval')
        require(len(description)<=1800,'Описание слишком длинное для строки сметы, разделите позицию')
        if not is_fixed_price and not pending and not item.get('allow_zero'):
            require(item.get('price_name') or not release,f'Для строки прайса {row} укажите price_name (название изделия из прайса)')
            require(not item.get('price_name') or clean(item['price_name'])==clean(source['A']),f'Строка прайса {row} не совпадает с price_name: в прайсе «{source["A"]}», ожидалось «{item.get("price_name")}». Возможно, строки в таблице сдвинулись')
        if not is_fixed_price and item.get('unit') is not None:
            if item['unit'] != source.get('B'):
                raise ValueError(f'Единица не совпадает с прайсом (позиция: {description}): item.unit={item["unit"]}, source.B={source.get("B")}')
            require(item['unit']==source['B'],'Единица не совпадает с прайсом, пересчитайте количество в единицу прайса')
        # Quoting a net price requires an explicit, approved conversion to gross.
        displayed=unit_price*(1+rate/100) if basis=='excludes_vat' else unit_price
        displayed=displayed.quantize(Decimal(1) if places==0 else Decimal('.01'),rounding=ROUND_HALF_UP)  # без копеек: цена округляется до рубля до умножения, строка сходится
        require(places!=0 or displayed%1==0,f'Строка {row}: Цена должна быть целым числом при money_decimals=0')
        amount=(qty*displayed).quantize(quantum,rounding=ROUND_HALF_UP)
        require(places!=0 or amount%1==0,f'Строка {row}: Сумма должна быть целым числом при money_decimals=0')
        if is_fixed_price:
            price_source=f'цена по решению сотрудника: {item["fixed_price_basis"]}'
        elif pending:
            price_source='цена не из прайса: изделие выбрано, цена 0 — специалист добавит'
        elif item.get('allow_zero'):
            price_source='цена не из прайса: нулевая позиция по решению сотрудника'
        else:
            price_source=f'{PRICE_URL}&range=D{row}'
        items.append({'group':clean(item['group']),'description':clean(description),'unit':source['B'],'quantity':qty,'price':displayed,'amount':amount,'source':price_source,'quantity_source':item['quantity_source'],'variation_approval':item.get('variation_approval')})
    items.sort(key=lambda i:GROUP_RANK[i['group']])  # стабильная сортировка: порядок групп по эталону
    materials=sum((i['amount'] for i in items),Decimal(0))
    extras=[]
    for charge in data.get('charges',[]):
        require(charge.get('name'),'Не указано название дополнительной работы')
        require(charge.get('approval_source'),'Нет основания стоимости дополнительной работы')
        amount=number(charge['amount']);require(amount>=0,'Отрицательная стоимость дополнительной работы')
        check_client_text(charge['name'],'Название дополнительной строки')
        extras.append({'name':clean(charge['name']),'amount':amount.quantize(quantum,rounding=ROUND_HALF_UP),'approval_source':charge['approval_source']})
    delivery=[c for c in extras if c['name'].lower().startswith('доставка')]
    require(len(delivery)<=1,'Доставка в КП одна строка: передано несколько строк доставки')
    extras=[c for c in extras if c not in delivery]
    extras.append(delivery[0] if delivery else {'name':DELIVERY_NAME,'amount':Decimal(0).quantize(quantum),'approval_source':'решение сотрудника от 20.11.2026: доставка всегда 0'})
    total=materials+sum((c['amount'] for c in extras),Decimal(0))
    return {'items':items,'materials':materials,'charges':extras,'total':total,'places':places,'basis':basis,'vat_rate':rate}

def children(node,name):return [x for x in node.childNodes if x.nodeType==x.ELEMENT_NODE and x.tagName==name]
def elements(node,name):return list(node.getElementsByTagName(name))
def text_content(node):return ''.join(t.firstChild.data if t.firstChild else '' for t in elements(node,'w:t'))

def set_text(node,value):
    texts=elements(node,'w:t')
    if not texts:
        p=node if node.tagName=='w:p' else elements(node,'w:p')[0]
        r=node.ownerDocument.createElementNS(W,'w:r');p.appendChild(r)
        t=node.ownerDocument.createElementNS(W,'w:t');r.appendChild(t);texts=[t]
    for t in texts:
        for child in list(t.childNodes):t.removeChild(child)
    texts[0].appendChild(node.ownerDocument.createTextNode(clean(value)))
    texts[0].setAttribute('xml:space','preserve')

def fill_tokens(root,tokens):
    for t in elements(root,'w:t'):
        if t.firstChild:
            value=t.firstChild.data
            for key,replacement in tokens.items():value=value.replace('{{'+key+'}}',str(replacement) if key=='CUSTOMER' or key.startswith(VERBATIM_TOKENS) else clean(replacement))
            t.firstChild.data=value

def format_term_text(doc,text,term_index,template_rpr=None):
    """Create formatted runs for a term: bold start before dash for terms 1-3, bold 'Расчеты' for 4, all bold for 5."""
    runs=[]
    if term_index<=3:
        # Пункты 1-3: жирным только начало до первого тире
        dash_pos=text.find('–')if '–'in text else text.find('-')
        if dash_pos>0:
            bold_part=text[:dash_pos].strip()
            rest=text[dash_pos:]
            if bold_part:
                r_bold=doc.createElementNS(W,'w:r')
                rpr=_clone_or_create_rpr(doc,template_rpr,bold=True);r_bold.appendChild(rpr)
                t_bold=doc.createElementNS(W,'w:t');t_bold.setAttribute('xml:space','preserve');t_bold.appendChild(doc.createTextNode(bold_part+' '));r_bold.appendChild(t_bold);runs.append(r_bold)
            if rest:
                r_norm=doc.createElementNS(W,'w:r')
                rpr=_clone_or_create_rpr(doc,template_rpr,bold=False);r_norm.appendChild(rpr)
                t_norm=doc.createElementNS(W,'w:t');t_norm.setAttribute('xml:space','preserve');t_norm.appendChild(doc.createTextNode(rest));r_norm.appendChild(t_norm);runs.append(r_norm)
        else:runs.append(create_run(doc,text,bold=False,template_rpr=template_rpr))
    elif term_index==4:
        # Пункт 4: жирным только слово "Расчеты"
        if 'Расчеты' in text:
            pos=text.find('Расчеты')
            if pos>=0:
                if pos>0:runs.append(create_run(doc,text[:pos],bold=False,template_rpr=template_rpr))
                r_bold=doc.createElementNS(W,'w:r')
                rpr=_clone_or_create_rpr(doc,template_rpr,bold=True);r_bold.appendChild(rpr)
                t_bold=doc.createElementNS(W,'w:t');t_bold.setAttribute('xml:space','preserve');t_bold.appendChild(doc.createTextNode('Расчеты'));r_bold.appendChild(t_bold);runs.append(r_bold)
                if pos+7<len(text):runs.append(create_run(doc,text[pos+7:],bold=False,template_rpr=template_rpr))
            else:runs.append(create_run(doc,text,bold=False,template_rpr=template_rpr))
        else:runs.append(create_run(doc,text,bold=False,template_rpr=template_rpr))
    else:  # term_index==5
        # Пункт 5: весь пункт жирным
        runs.append(create_run(doc,text,bold=True,template_rpr=template_rpr))
    return runs

def _clone_or_create_rpr(doc,template_rpr,bold):
    """Clone template rPr if available, adding bold if needed. Otherwise create minimal rPr."""
    if template_rpr is not None:
        rpr=template_rpr.cloneNode(True)
        # Ensure bold element is present/absent as needed
        bold_elem=elements(rpr,'w:b')
        if bold and not bold_elem:rpr.appendChild(doc.createElementNS(W,'w:b'))
        elif not bold and bold_elem:
            for b in bold_elem:rpr.removeChild(b)
    else:
        rpr=doc.createElementNS(W,'w:rPr')
        if bold:rpr.appendChild(doc.createElementNS(W,'w:b'))
    return rpr

def create_run(doc,text,bold=False,template_rpr=None):
    """Helper to create a single run with optional bold and optional template rPr."""
    r=doc.createElementNS(W,'w:r')
    if template_rpr is not None or bold:
        rpr=_clone_or_create_rpr(doc,template_rpr,bold)
        r.appendChild(rpr)
    t=doc.createElementNS(W,'w:t');t.setAttribute('xml:space','preserve');t.appendChild(doc.createTextNode(text));r.appendChild(t)
    return r

def matches_approved_terms(terms):
    """Check if terms exactly match the five approved terms (with dash normalization)."""
    if not terms or len(terms) != 5:
        return False
    approved = [
        'Срок производства материалов и комплектующих – 5-10 рабочих дней.',
        'Срок действия коммерческого предложения – 20 календарных дней.',
        'Гарантийный срок – 12 месяцев на материалы ограждающих конструкций и оборудование.',
        'Расчеты осуществляются по согласованию сторон.',
        'Стоимость, условия оплаты и сроки поставки указаны не для закупки по 223-ФЗ и 44-ФЗ.'
    ]
    for i, term in enumerate(terms):
        if clean(str(term)) != clean(approved[i]):
            return False
    return True

def apply_term_formatting(body,terms):
    """Replace term placeholders with formatted runs, copying rPr from template."""
    term_paras=[]
    for p in list(children(body,'w:p')):
        text=text_content(p)
        for i in range(1,6):
            marker=f'{{{{TERM_{i}}}}}'
            if marker in text and len(term_paras)<5:
                term_paras.append((i,p,text))
                break
    for term_idx,(i,para,old_text) in enumerate(term_paras):
        if i<=len(terms)and terms[i-1]:
            # Save template rPr from first existing run
            template_rpr=None
            existing_runs=children(para,'w:r')
            if existing_runs:
                first_run_rpr=children(existing_runs[0],'w:rPr')
                if first_run_rpr:template_rpr=first_run_rpr[0]
            # Clear existing content (but keep formatting attributes on the paragraph)
            for r in list(children(para,'w:r')):para.removeChild(r)
            # Add formatted runs with template rPr
            new_runs=format_term_text(para.ownerDocument,terms[i-1],i,template_rpr=template_rpr)
            for run in new_runs:para.appendChild(run)

def build(data,calc,output):
    with ZipFile(BASE/'template.docx') as z:parts={n:z.read(n) for n in z.namelist()}
    dom=minidom.parseString(parts['word/document.xml']);body=elements(dom,'w:body')[0]
    tables=children(body,'w:tbl');require(len(tables)==4,'Нарушена структура шаблона')
    d=date.fromisoformat(data['date']);stamp=f'№ {data["number"]} от «{d.day:02}» {MONTHS[d.month-1]} {d.year} г.'
    draft=not data.get('_release')
    company=data['company'];intro=company['intro'];benefits=company['benefits'];terms=data['terms']
    require(1<=len(intro)<=3 and len(benefits)<=8 and 1<=len(terms)<=5,'Условия КП: 1–5 пунктов; 1–3 вводных абзаца и до 8 преимуществ')
    require(sum(len(x) for x in intro)<=1100 and sum(len(x) for x in benefits)<=1000 and sum(len(x) for x in terms)<=900,'Текст титульного листа слишком длинный, согласуйте сокращение')
    signer=data.get('signer',{})
    # Строки о приложениях (решение сотрудника 25.11.2026, MCG-511, дословно из комментария d846caf6)
    appendices=['Приложение 1 – Подробная смета.','Приложение 2 – Выборочный референс-лист по чистым помещениям.']
    tokens={'NUMBER_DATE':stamp,'CUSTOMER':'Заказчик: '+data['customer']+'','SIGNER_NAME':signer.get('name') or 'Ответственный не подтверждён','SIGNER_ROLE':signer.get('role') or '','SIGNER_PHONE':signer.get('phone') or '','SIGNER_EMAIL':signer.get('email') or ''}
    for stem,values,count in [('INTRO',intro,3),('BENEFIT',benefits,8),('TERM',terms,5)]:
        for i in range(1,count+1):tokens[f'{stem}_{i}']=values[i-1] if i<=len(values) else ''
    for i,text in enumerate(appendices,1):tokens[f'APPENDIX_{i}']=text
    basis=calc['basis'];rate=fmt(calc['vat_rate'])
    gross=basis in ('includes_vat','excludes_vat')
    tokens.update({'SUMMARY_PRICE_HEADER':f'Стоимость с НДС {rate}%, руб.' if gross else 'Стоимость без НДС, руб.' if basis=='no_vat' else 'Стоимость, руб.','DETAIL_PRICE_HEADER':'Цена за ед. с НДС, руб.' if gross else 'Цена за ед., руб.','DETAIL_AMOUNT_HEADER':'Сумма с НДС, руб.' if gross else 'Сумма, руб.','GRAND_TOTAL':fmt(calc['total'],calc['places']),'MATERIALS_TOTAL':fmt(calc['materials'],calc['places'])})
    summary=tables[0];rows=children(summary,'w:tr');prototype=rows[1];total=rows[2]
    records=[{'name':'Производство материалов и комплектующих','amount':calc['materials']}]+calc['charges']
    require(len(records)<=6,'Сводная таблица не помещается в титульный лист, согласуйте отдельное приложение')
    for i,record in enumerate(records,1):
        row=prototype.cloneNode(True);fill_tokens(row,{'SUMMARY_N':str(i),'SUMMARY_NAME':record['name'],'SUMMARY_AMOUNT':fmt(record['amount'],calc['places'])});summary.insertBefore(row,total)
    summary.removeChild(prototype)
    detail=tables[2];rows=children(detail,'w:tr');group_proto,item_proto,total=rows[1:]
    groups=OrderedDict()
    for item in calc['items']:groups.setdefault(item['group'],[]).append(item)
    for name,items in groups.items():
        group=group_proto.cloneNode(True);fill_tokens(group,{'GROUP_NAME':name});detail.insertBefore(group,total)
        for i,item in enumerate(items,1):
            row=item_proto.cloneNode(True);fill_tokens(row,{'ITEM_N':f'{i}.','ITEM_DESCRIPTION':item['description'],'ITEM_UNIT':item['unit'],'ITEM_QUANTITY':fmt(item['quantity']),'ITEM_PRICE':fmt(item['price'],calc['places']),'ITEM_AMOUNT':fmt(item['amount'],calc['places'])});detail.insertBefore(row,total)
    detail.removeChild(group_proto);detail.removeChild(item_proto)
    # Apply term formatting only if explicit flag or exact match to approved terms (R9-4)
    should_format_terms=data.get('apply_term_formatting',False) or matches_approved_terms(terms)
    if should_format_terms:
        apply_term_formatting(body,terms)
    # Empty optional text slots must not leave list markers on the cover.
    for p in list(children(body,'w:p')):
        original=text_content(p)
        if any(original=='{{'+k+'}}' and not v for k,v in tokens.items()) and not elements(p,'w:drawing'):body.removeChild(p)
    fill_tokens(dom,tokens)
    require(not re.search(r'\{\{[^}]+\}\}',dom.toxml()),'Остались незаполненные поля шаблона')
    parts['word/document.xml']=dom.toxml(encoding='UTF-8')
    output.parent.mkdir(parents=True,exist_ok=True)
    require(not output.exists(),'Выходной DOCX уже существует, выберите новую редакцию')
    with ZipFile(output,'x',ZIP_DEFLATED) as z:
        for name,content in parts.items():z.writestr(name,content)

def main():
    ap=argparse.ArgumentParser(description=__doc__)
    ap.add_argument('input',type=Path);ap.add_argument('output',type=Path)
    ap.epilog = 'Передайте свежий ответ Google Sheets MCP sheets_read в stdin.'
    ap.add_argument('-r','--release',action='store_true')
    args=ap.parse_args();data=json.loads(args.input.read_text());data['_release']=args.release
    output=args.output.resolve();require(output.suffix=='.docx','Результат должен иметь расширение .docx')
    require(not output.is_relative_to(BASE),'Результаты заказа сохраняйте вне папки шаблона')
    audit=output.with_suffix('.calculation.json');require(not audit.exists(),'Файл расчёта уже существует')
    require(not sys.stdin.isatty(), 'Передайте свежий ответ Google Sheets MCP в stdin')
    google_response = sys.stdin.buffer.read(2_000_001)
    require(0 < len(google_response) <= 2_000_000, 'Ответ Google Sheets отсутствует либо превышает 2 МБ')
    calc=calculate(data,price_rows(json.loads(google_response, parse_float=Decimal)),args.release)
    calc['price_source']=PRICE_URL
    calc['google_sheets_response_sha256']=hashlib.sha256(google_response).hexdigest()
    calc['input_sha256']=hashlib.sha256(args.input.read_bytes()).hexdigest()
    calc['status']='requires_visual_review' if args.release else 'draft'
    build(data,calc,output)
    audit.write_text(json.dumps(calc,ensure_ascii=False,indent=2,default=str))
    print(output);print(audit)

if __name__=='__main__':
    try:main()
    except (ValueError,KeyError,FileNotFoundError) as e:raise SystemExit('ОШИБКА: '+str(e))
