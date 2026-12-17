// Test publicznego wydania. Nigdy nie korzysta z klucza ani z danych klienta.
import { serve } from './stdio.mjs';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Readable, Writable } from 'node:stream';

const requests = [
  { id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'przypominamy-check', version: '1' } } },
  { method: 'notifications/initialized' },
  { id: 2, method: 'tools/list', params: {} },
  { id: 3, method: 'tools/call', params: { name: 'count_sms_parts', arguments: { text: 'OK🙂' } } },
  { id: 4, method: 'tools/call', params: { name: 'pricing', arguments: {} } },
];
let lines = '';
await serve({
  input: Readable.from(requests.map(r => JSON.stringify({ jsonrpc: '2.0', ...r }) + '\n')),
  output: new Writable({ write(chunk, _, done) { lines += chunk; done(); } }),
  fetcher: fetch,
});
const results = lines.trim().split('\n').map(line => JSON.parse(line));
assert.deepEqual(results.map(r => r.id), [1, 2, 3, 4]);
for (const r of results) assert.ok(!r.error && !r.result.isError, 'MCP request ' + r.id + ' failed');
const [init, list, count, pricing] = results.map(r => r.result);
assert.equal(init.serverInfo.version, JSON.parse(readFileSync('server.json', 'utf8')).version);
const names = new Set(list.tools.map(t => t.name));
assert.equal(names.size, 30);
for (const name of ['send_reminder', 'cancel_reminder', 'send_sms', 'send_mms', 'send_voice', 'get_report']) assert.ok(names.has(name));
assert.equal(count.structuredContent.length, 4);
assert.equal(count.structuredContent.parts, 1);
assert.equal(pricing.structuredContent.currency, 'PLN');
console.log(init.serverInfo.version, names.size, 'tools, count_sms_parts and pricing OK');
