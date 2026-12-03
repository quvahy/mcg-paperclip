import { createSheetsApi } from '/paperclip/tools/mcg-google-sheets/server.mjs';

let account = '';
for await (const chunk of process.stdin.setEncoding('utf8')) account += chunk;
const api = createSheetsApi({
  spreadsheetId: '1QW5KsSjyOE8cyI2Vd7AYB1HwuFZmlCswzqHY1iFC3A4',
  loadAccount: async () => JSON.parse(account),
});
const source = await api('/values:batchGet', {
  query: { ranges: "'Лист1'!A:D", valueRenderOption: 'UNFORMATTED_VALUE' },
});
process.stdout.write(JSON.stringify(source));
