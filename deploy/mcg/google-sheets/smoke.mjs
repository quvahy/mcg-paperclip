import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire('/app/server/package.json');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StdioClientTransport } = require('@modelcontextprotocol/sdk/client/stdio.js');
const spreadsheetId = process.argv[2];
const priceSheet = 'Лист1';
const title = 'MCG_MCP_TEST_' + randomUUID().slice(0, 8);
let secret = '';
for await (const chunk of process.stdin.setEncoding('utf8')) secret += chunk;
const transport = new StdioClientTransport({
  command: process.execPath,
  args: [new URL('./server.mjs', import.meta.url).pathname, spreadsheetId, priceSheet],
  env: { MCG_SHEETS_SERVICE_ACCOUNT: secret },
  stderr: 'inherit',
});
const client = new Client({ name: 'mcg-sheets-smoke', version: '1.0.0' });
async function call(name, args = {}) {
  const output = await client.callTool({ name, arguments: args });
  assert(!output.isError, JSON.stringify(output.content));
  return output.structuredContent;
}
let tabId;
try {
  await client.connect(transport);
  const { tools } = await client.listTools();
  assert.equal(tools.length, 8);
  if (process.argv[3] === 'catalog') {
    process.stdout.write(JSON.stringify(tools) + '\n');
  } else {
    const overview = await call('sheets_inspect');
    assert.equal(overview.spreadsheetId, spreadsheetId);
    assert(overview.sheets.some(({ properties }) => properties.title === priceSheet));
    const prices = await call('prices_query', { limit: 3, sort: 'price_asc', minPrice: 0 });
    assert(prices.total > 0 && prices.items.length > 0);
    assert(prices.items.every(({ salePrice, source }) => salePrice >= 0 && source.includes('#gid=')));
    const created = await call('sheets_create_tab', { title });
    tabId = created.replies[0].addSheet.properties.sheetId;
    assert(Number.isInteger(tabId));
    const range = `${title}!A1:B1`;
    await call('sheets_write', { data: [{ range, values: [['Тест MCP', 150]] }] });
    await call('sheets_append', { range: `${title}!A1:B2`, values: [['Тест добавления', '=B1+1']], mode: 'USER_ENTERED' });
    await call('sheets_batch_update', { requests: [
      { repeatCell: {
        range: { sheetId: tabId, startRowIndex: 0, endRowIndex: 1, startColumnIndex: 0, endColumnIndex: 1 },
        cell: { userEnteredFormat: { textFormat: { bold: true } } }, fields: 'userEnteredFormat.textFormat.bold',
      } },
    ] });
    const data = await call('sheets_read', { ranges: [`${title}!A1:B2`] });
    assert.deepEqual(data.valueRanges[0].values, [['Тест MCP', 150], ['Тест добавления', 151]]);
    const formula = await call('sheets_read', { ranges: [`${title}!B2`], render: 'FORMULA' });
    assert.deepEqual(formula.valueRanges[0].values, [['=B1+1']]);
    await call('sheets_clear', { ranges: [`${title}!A2:B2`] });
    const cleared = await call('sheets_read', { ranges: [`${title}!A1:B2`] });
    assert.deepEqual(cleared.valueRanges[0].values, [['Тест MCP', 150]]);
    console.log('MCP smoke: каталог, метаданные, выборка прайса, создание листа, запись, добавление, формула, форматирование и очистка прошли.');
  }
} finally {
  try {
    if (tabId !== undefined) {
      await call('sheets_batch_update', { requests: [{ deleteSheet: { sheetId: tabId } }] });
      const after = await call('sheets_inspect');
      assert(!after.sheets.some(({ properties }) => properties.sheetId === tabId));
      console.log('Тестовая вкладка удалена, удаление проверено.');
    }
  } finally {
    await client.close();
  }
}
