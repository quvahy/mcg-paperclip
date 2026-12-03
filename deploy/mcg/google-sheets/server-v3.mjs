import { createSign } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const tokenUrl = 'https://oauth2.googleapis.com/token';
const sheetsUrl = 'https://sheets.googleapis.com/v4/spreadsheets';
const metadataFields = 'spreadsheetId,spreadsheetUrl,properties(title,locale,timeZone),sheets(properties(sheetId,title,index,sheetType,gridProperties)),namedRanges';
const priceHeaders = ['Название', 'Единицы', 'Закупка', 'Продажа'];

const encode = (data) => Buffer.from(JSON.stringify(data)).toString('base64url');
const normalize = (value) => String(value ?? '').normalize('NFKC').toLowerCase().replaceAll('ё', 'е').trim();

async function request(url, options, fetcher) {
  const response = await fetcher(url, { ...options, redirect: 'error', signal: AbortSignal.timeout(25_000) });
  const body = await response.json();
  if (!response.ok) {
    const reason = body.error?.status ?? body.error ?? 'REQUEST_FAILED';
    const safeReason = typeof reason === 'string' && /^[a-z_]+$/i.test(reason) ? reason : 'REQUEST_FAILED';
    throw new Error(`Google API HTTP ${response.status}: ${safeReason}`);
  }
  return body;
}

export function createSheetsApi({ spreadsheetId, loadAccount, fetcher = fetch }) {
  if (!/^[A-Za-z0-9_-]{20,}$/.test(spreadsheetId ?? '')) throw new Error('Некорректный ID таблицы.');
  const tokens = new Map();
  async function accessToken(write) {
    const cached = tokens.get(write);
    const now = Math.floor(Date.now() / 1000);
    if (cached && cached.expires > now + 60) return cached.token;
    const account = await loadAccount();
    if (account.type !== 'service_account' || !account.client_email || !account.private_key) {
      throw new Error('Некорректный ключ сервисного аккаунта Google.');
    }
    const scope = 'https://www.googleapis.com/auth/spreadsheets' + (write ? '' : '.readonly');
    const claims = { iss: account.client_email, scope, aud: tokenUrl, iat: now, exp: now + 900 };
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(claims)}`;
    const signature = createSign('RSA-SHA256').update(unsigned).sign(account.private_key, 'base64url');
    const body = new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${signature}`,
    });
    const data = await request(tokenUrl, { method: 'POST', body }, fetcher);
    if (!data.access_token) throw new Error('Google не вернул токен.');
    tokens.set(write, { expires: now + Number(data.expires_in), token: data.access_token });
    return data.access_token;
  }
  return async (path, { body, method = 'GET', query } = {}) => {
    const url = new URL(`${sheetsUrl}/${spreadsheetId}${path}`);
    if (query) url.search = new URLSearchParams(query);
    const headers = { Authorization: 'Bearer ' + await accessToken(method !== 'GET') };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    return request(url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, fetcher);
  };
}

export function selectPrices(values, { query, category, unit, minPrice, maxPrice, sort, offset = 0, limit = 25 } = {}) {
  if (!priceHeaders.every((header, index) => String(values[0]?.[index] ?? '').trim() === header)) {
    throw new Error('В строке 1 ожидаются заголовки A «Название», B «Единицы», C «Закупка», D «Продажа».');
  }
  if (minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice) {
    throw new Error('Нижняя граница цены больше верхней.');
  }
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  const items = [];
  let currentCategory = '';
  for (const [index, row] of values.slice(1).entries()) {
    const name = String(row[0] ?? '').trim();
    const currentUnit = String(row[1] ?? '').trim();
    if (!name) continue;
    if (!currentUnit) {
      if (row.slice(1, 4).every((value) => value === '' || value == null)) currentCategory = name;
      continue;
    }
    const price = typeof row[3] === 'number' && Number.isFinite(row[3]) && row[3] >= 0 ? row[3] : null;
    if (!terms.every((term) => normalize(name).includes(term))) continue;
    if (category && !normalize(currentCategory).includes(normalize(category))) continue;
    if (unit && normalize(currentUnit).replace(/\.+$/, '') !== normalize(unit).replace(/\.+$/, '')) continue;
    if (minPrice !== undefined && (price === null || price < minPrice)) continue;
    if (maxPrice !== undefined && (price === null || price > maxPrice)) continue;
    items.push({ row: index + 2, name, unit: currentUnit, category: currentCategory, salePrice: price });
  }
  if (sort === 'price_asc' || sort === 'price_desc') {
    const direction = sort === 'price_asc' ? 1 : -1;
    items.sort((left, right) => {
      if (left.salePrice === null) return right.salePrice === null ? 0 : 1;
      if (right.salePrice === null) return -1;
      return direction * (left.salePrice - right.salePrice);
    });
  }
  return { total: items.length, offset, items: items.slice(offset, offset + limit) };
}

const a1 = (title) => "'" + title.replaceAll("'", "''") + "'";
const dataSet = (range, values) => ({ range, values });
const excludedBatchRequests = new Set(['addDataSource', 'updateDataSource', 'deleteDataSource', 'refreshDataSource']);

export function toolResult(result, write) {
  let text = JSON.stringify(result);
  if (Buffer.byteLength(text) > 240_000) {
    if (!write) throw new Error('Ответ слишком большой. Запроси меньший диапазон.');
    result = { applied: true, resultOmitted: true };
    text = JSON.stringify(result);
  }
  return { content: [{ type: 'text', text }], structuredContent: result };
}

export function createOperations(api, priceSheet) {
  return {
    sheets_inspect: () => api('', { query: { fields: metadataFields } }),
    sheets_read: ({ ranges, render = 'UNFORMATTED_VALUE' }) => {
      if (!ranges?.length) {
        return {
          status: 'input_required',
          message: 'Передай непустой массив ranges с нужными диапазонами A1. Для поиска позиций по названию используй prices_query.',
          example: { ranges: [`${a1(priceSheet)}!A1:D1`] },
        };
      }
      return api('/values:batchGet', { query: [...ranges.map((range) => ['ranges', range]), ['valueRenderOption', render]] });
    },
    prices_query: async ({ queries, ...filters }) => {
      if (queries && filters.query !== undefined) throw new Error('Укажи query или queries.');
      const info = await api('', { query: { fields: 'spreadsheetUrl,sheets(properties(sheetId,title))' } });
      const sheet = info.sheets.find(({ properties }) => properties.title === priceSheet)?.properties;
      if (!sheet) throw new Error(`Лист «${priceSheet}» не найден.`);
      const sourceRange = `${a1(sheet.title)}!A:D`;
      const { values = [] } = await api('/values/' + encodeURIComponent(sourceRange), {
        query: { valueRenderOption: 'UNFORMATTED_VALUE' },
      });
      const select = (criteria) => {
        const selection = selectPrices(values, criteria);
        return {
          ...selection,
          items: selection.items.map((item) => ({
            ...item,
            source: `${info.spreadsheetUrl.split('#')[0]}#gid=${sheet.sheetId}&range=D${item.row}`,
          })),
        };
      };
      return {
        sheet: sheet.title,
        readAt: new Date().toISOString(),
        ...(queries
          ? { results: queries.map((query) => ({ query, ...select({ ...filters, query }) })) }
          : select(filters)),
      };
    },
    sheets_write: ({ data, mode = 'RAW' }) =>
      api('/values:batchUpdate', { method: 'POST', body: { valueInputOption: mode, data } }),
    sheets_append: ({ range, values, mode = 'RAW' }) =>
      api('/values/' + encodeURIComponent(range) + ':append', {
        method: 'POST', query: { valueInputOption: mode, insertDataOption: 'INSERT_ROWS' }, body: dataSet(range, values),
      }),
    sheets_clear: ({ ranges }) =>
      api('/values:batchClear', { method: 'POST', body: { ranges } }),
    sheets_create_tab: ({ title }) =>
      api(':batchUpdate', { method: 'POST', body: { requests: [{ addSheet: { properties: { title } } }] } }),
    sheets_batch_update: ({ requests }) => {
      for (const operation of requests) {
        const keys = Object.keys(operation);
        if (keys.length !== 1 || excludedBatchRequests.has(keys[0])) {
          throw new Error('У каждого изменения должен быть один тип операции внутри таблицы Google Sheets.');
        }
      }
      return api(':batchUpdate', { method: 'POST', body: { requests } });
    },
  };
}

async function main() {
  const require = createRequire(process.env.PAPERCLIP_SHEETS_NODE_PACKAGE ?? '/app/server/package.json');
  const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
  const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
  const { z } = require('zod');
  const [spreadsheetId, priceSheet, credentialsPath] = process.argv.slice(2);
  if (!priceSheet) throw new Error('Укажи ID таблицы и название листа прайса.');
  const api = createSheetsApi({
    spreadsheetId,
    loadAccount: async () => {
      const secret = credentialsPath ? await readFile(credentialsPath, 'utf8') : process.env.MCG_SHEETS_SERVICE_ACCOUNT;
      if (!secret) throw new Error('Секрет сервисного аккаунта MCG отсутствует.');
      try { return JSON.parse(secret); }
      catch { throw new Error('Некорректный формат секрета сервисного аккаунта MCG.'); }
    },
  });
  const operations = createOperations(api, priceSheet);
  const server = new McpServer({ name: 'mcg-google-sheets', version: '1.0.0' });
  const range = z.string().min(1).max(400);
  const ranges = z.array(range).min(1).max(25);
  const cell = z.union([z.string().max(50_000), z.number(), z.boolean(), z.null()]);
  const matrix = z.array(z.array(cell).min(1).max(250)).min(1).max(1000);
  const mode = z.enum(['RAW', 'USER_ENTERED']).optional();
  const tools = [
    ['sheets_inspect', 'Показать вкладки, числовые sheetId, размер сетки и именованные диапазоны таблицы MCG.', {}, 'read'],
    ['sheets_read', 'Прочитать диапазоны A1. Передай ranges массивом строк, например {"ranges":["Лист1!A1:D1"]}. Без ranges возвращается подсказка без чтения таблицы.', {
      ranges: ranges.optional(), render: z.enum(['UNFORMATTED_VALUE', 'FORMATTED_VALUE', 'FORMULA']).optional(),
    }, 'read'],
    ['prices_query', 'Выбрать позиции основного прайса по словам, категории, единице и цене продажи. Для нескольких наименований передай queries одним вызовом: все группы берутся из одного свежего чтения листа. Возвращает ссылку на строку. null означает, что продажная цена не подтверждена числом.', {
      query: z.string().max(300).optional(), category: z.string().max(300).optional(), unit: z.string().max(60).optional(),
      queries: z.array(z.string().trim().min(1).max(300)).min(1).max(25).optional(),
      minPrice: z.number().nonnegative().optional(), maxPrice: z.number().nonnegative().optional(),
      sort: z.enum(['row', 'price_asc', 'price_desc']).optional(),
      offset: z.number().int().nonnegative().optional(), limit: z.number().int().min(1).max(100).optional(),
    }, 'read'],
    ['sheets_write', 'Записать или заменить значения в диапазонах. RAW сохраняет значения буквально, USER_ENTERED позволяет формулы.', {
      data: z.array(z.object({ range, values: matrix })).min(1).max(25), mode,
    }, 'destructive'],
    ['sheets_append', 'Добавить строки после логической таблицы в диапазоне A1.', { range, values: matrix, mode }, 'write'],
    ['sheets_clear', 'Очистить значения диапазонов, сохраняя оформление.', { ranges }, 'destructive'],
    ['sheets_create_tab', 'Создать пустую вкладку в таблице MCG.', { title: z.string().trim().min(1).max(100) }, 'write'],
    ['sheets_batch_update', 'Выполнить структурные операции Google Sheets API внутри таблицы MCG. Используй для форматов, строк, столбцов, формул, фильтров, диаграмм, переименования, копирования внутри таблицы и удаления вкладок.', {
      requests: z.array(z.record(z.string(), z.record(z.string(), z.unknown()))).min(1).max(50),
    }, 'destructive'],
  ];
  for (const [name, description, inputSchema, risk] of tools) {
    server.registerTool(name, {
      description, inputSchema,
      annotations: { readOnlyHint: risk === 'read', destructiveHint: risk === 'destructive', idempotentHint: risk === 'read', openWorldHint: true },
    }, async (args) => {
      try {
        if (risk !== 'read' && Buffer.byteLength(JSON.stringify(args)) > 512_000) {
          throw new Error('Объём записи превышает 512 КБ. Разбей изменения на части.');
        }
        return toolResult(await operations[name](args), risk !== 'read');
      } catch (error) {
        return { isError: true, content: [{ type: 'text', text: error.message }] };
      }
    });
  }
  await server.connect(new StdioServerTransport());
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

