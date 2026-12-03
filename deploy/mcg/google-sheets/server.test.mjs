import assert from 'node:assert/strict';
import { generateKeyPairSync, verify } from 'node:crypto';
import test from 'node:test';
import { createOperations, createSheetsApi, selectPrices, toolResult } from './server-v3.mjs';

const headings = ['Название', 'Единицы', 'Закупка', 'Продажа'];
const values = [
  headings,
  ['Двери'],
  ['Дверь герметичная', 'шт.', 11, 20],
  [],
  ['Дверь остеклённая', 'шт', 12, 30],
  ['Дверь без цены', 'шт', 10, '-'],
  ['Расходники'],
  ['Комплект для двери', 'уп', 0, 0],
  ['Дверь с текстовой ценой', 'шт', 10, '60'],
];

test('price filters preserve source rows and keep missing prices out of numeric ranges', () => {
  assert.deepEqual(selectPrices(values, {
    query: 'остекленная дверь', category: 'двЕри', unit: 'шт.', minPrice: 20, maxPrice: 30,
  }).items, [{ row: 5, name: 'Дверь остеклённая', unit: 'шт', category: 'Двери', salePrice: 30 }]);
  assert.deepEqual(selectPrices(values, { sort: 'price_desc', offset: 1, limit: 3 }).items.map((row) => row.salePrice), [20, 0, null]);
  assert.equal(selectPrices(values, { minPrice: 0, maxPrice: 0 }).total, 1);
  assert.equal(selectPrices(values).items.at(-1).salePrice, null);
  assert.throws(() => selectPrices(values, { minPrice: 30, maxPrice: 20 }), /граница/);
  assert.throws(() => selectPrices([['Название', 'Единицы', 'Закупка', 'Удалено']]), /заголовки/);
});

test('operations use fixed spreadsheet paths, literal writes, and native atomic updates', async () => {
  const calls = [];
  const api = async (path, options) => {
    calls.push([path, options]);
    if (path === '') return { spreadsheetUrl: 'https://docs.google.com/spreadsheets/d/test/edit', sheets: [{ properties: { sheetId: 412, title: "Прайс O'K" } }] };
    return { values };
  };
  const operations = createOperations(api, "Прайс O'K");
  assert.equal((await operations.prices_query({ limit: 1 })).items[0].source.endsWith('gid=412&range=D3'), true);
  assert.equal(decodeURIComponent(calls.at(-1)[0]), "/values/'Прайс O''K'!A:D");
  calls.length = 0;
  const matches = await operations.prices_query({ queries: ['герметичная', 'остеклённая', 'неизвестная'], limit: 2 });
  assert.deepEqual(matches.results.map(({ query, items }) => [query, items.map(({ salePrice }) => salePrice)]),
    [['герметичная', [20]], ['остеклённая', [30]], ['неизвестная', []]]);
  assert.equal(matches.results[1].items[0].source.endsWith('gid=412&range=D5'), true);
  assert.equal(calls.length, 2);
  await operations.prices_query({ queries: ['герметичная'] });
  assert.equal(calls.length, 4, 'each batch reads current data independently');
  await assert.rejects(operations.prices_query({ query: 'дверь', queries: ['дверь'] }), /query или queries/);
  assert.equal(calls.length, 4);
  const range = "'Прайс O''K'!D3";
  assert.deepEqual(await operations.sheets_read({}), {
    status: 'input_required',
    message: 'Передай непустой массив ranges с нужными диапазонами A1. Для поиска позиций по названию используй prices_query.',
    example: { ranges: ["'Прайс O''K'!A1:D1"] },
  });
  assert.equal(calls.length, 4, 'missing ranges does not read the spreadsheet');
  await operations.sheets_read({ ranges: [range, range], render: 'FORMULA' });
  assert.deepEqual(calls.at(-1)[1].query, [['ranges', range], ['ranges', range], ['valueRenderOption', 'FORMULA']]);
  await operations.sheets_write({ data: [{ range, values: [['=1+1']] }] });
  assert.equal(calls.at(-1)[1].body.valueInputOption, 'RAW');
  await operations.sheets_append({ range, values: [[3]], mode: 'USER_ENTERED' });
  assert.deepEqual(calls.at(-1)[1].query, { valueInputOption: 'USER_ENTERED', insertDataOption: 'INSERT_ROWS' });
  await operations.sheets_clear({ ranges: [range] });
  assert.deepEqual(calls.at(-1)[1].body, { ranges: [range] });
  await operations.sheets_create_tab({ title: 'Тест' });
  assert.deepEqual(calls.at(-1)[1].body, { requests: [{ addSheet: { properties: { title: 'Тест' } } }] });
  const requests = [{ duplicateSheet: { sourceSheetId: 412 } }, { deleteSheet: { sheetId: 456 } }];
  await operations.sheets_batch_update({ requests });
  assert.deepEqual(calls.at(-1)[1].body, { requests });
  assert.throws(() => operations.sheets_batch_update({ requests: [{ addDataSource: {} }] }), /изменения/);
});

test('Google JWT is signed and readonly and write credentials are cached separately', async () => {
  const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const scopes = [];
  const requests = [];
  const spreadsheetId = 'test_fixed_spreadsheet_id';
  const api = createSheetsApi({
    spreadsheetId,
    loadAccount: async () => ({ type: 'service_account', client_email: 'test@example.com', private_key: privateKey }),
    fetcher: async (url, options) => {
      if (String(url) === 'https://oauth2.googleapis.com/token') {
        const [header, claims, signature] = options.body.get('assertion').split('.');
        assert(verify('RSA-SHA256', Buffer.from(header + '.' + claims), publicKey, Buffer.from(signature, 'base64url')));
        scopes.push(JSON.parse(Buffer.from(claims, 'base64url')).scope);
        return Response.json({ access_token: 'test' + scopes.length, expires_in: 3600 });
      }
      requests.push([String(url), options.headers.Authorization]);
      assert.equal(options.redirect, 'error');
      return Response.json({});
    },
  });
  await api('', { query: { fields: 'spreadsheetId' } });
  await api('', { query: { fields: 'spreadsheetId' } });
  await api(':batchUpdate', { method: 'POST', body: { requests: [] } });
  assert.deepEqual(scopes, ['https://www.googleapis.com/auth/spreadsheets.readonly', 'https://www.googleapis.com/auth/spreadsheets']);
  assert.deepEqual(requests, [
    [`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId`, 'Bearer test1'],
    [`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}?fields=spreadsheetId`, 'Bearer test1'],
    [`https://sheets.googleapis.com/v4/spreadsheets/${spreadsheetId}:batchUpdate`, 'Bearer test2'],
  ]);
});

test('large responses never turn a successful mutation into a retryable failure', () => {
  const payload = { detail: 'я'.repeat(121_000) };
  assert.throws(() => toolResult(payload, false), /меньший диапазон/);
  assert.deepEqual(toolResult(payload, true).structuredContent, { applied: true, resultOmitted: true });
});
