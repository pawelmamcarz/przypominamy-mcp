import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { Readable, Writable } from 'node:stream';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { serve } from './stdio.mjs';

const endpoint = 'https://mcp.przypominamy.com/mcp';
const rpc = (id, method, params = {}) => ({ jsonrpc: '2.0', id, method, params });
const success = (id, result) => ({ jsonrpc: '2.0', id, result });
const init = rpc(0, 'initialize', { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'test', version: '1' } });
const initialized = { jsonrpc: '2.0', method: 'notifications/initialized' };
const list = rpc('lista', 'tools/list');

async function exchange(messages, respond, apiKey) {
  const calls = [];
  let stdout = '';
  await serve({
    apiKey,
    input: Readable.from(messages.map(m => (typeof m === 'string' ? m : JSON.stringify(m)) + '\r\n')),
    output: new Writable({ write(chunk, _, done) { stdout += chunk.toString(); done(); } }),
    fetcher: async (url, options) => {
      const request = new Request(url, options);
      calls.push(request);
      return respond(JSON.parse(options.body), request);
    },
  });
  const replies = stdout.split('\n').filter(Boolean).map(line => JSON.parse(line));
  return { calls, replies };
}

test('negocjuje wersję, przekazuje powiadomienie bez odpowiedzi i pobiera narzędzia bez klucza', async () => {
  const input = [init, initialized, list];
  const tools = Array.from({ length: 30 }, (_, i) => ({ name: 'tool_' + i, inputSchema: { type: 'object' } }));
  const negotiated = success(0, { protocolVersion: '2025-06-18' });
  const result = success('lista', { tools });
  const { calls, replies } = await exchange(input, ({ method }) => {
    if (method === 'initialize') return Response.json(negotiated);
    if (method === 'notifications/initialized') return new Response(null, { status: 202 });
    return Response.json(result);
  });
  assert.deepEqual(replies, [negotiated, result]);
  assert.deepEqual(await Promise.all(calls.map(r => r.json())), input);
  for (const [i, request] of calls.entries()) {
    assert.equal(request.url, endpoint);
    assert.equal(request.method, 'POST');
    assert.equal(request.redirect, 'error');
    assert.equal(request.headers.get('authorization'), null);
    assert.equal(request.headers.get('content-type'), 'application/json');
    assert.equal(request.headers.get('accept'), 'application/json, text/event-stream');
    assert.equal(request.headers.get('mcp-protocol-version'), i ? '2025-06-18' : null);
  }
});

test('przekazuje argumenty i wielowierszową treść, a klucz umieszcza wyłącznie w nagłówku', async () => {
  const key = 'pk_test_fixture';
  const request = rpc(2, 'tools/call', { name: 'count_sms_parts', arguments: { text: 'Łódź\n🌞' } });
  const result = success(2, { content: [{ type: 'text', text: 'Łódź\n🌞' }] });
  const { calls, replies } = await exchange([request], () =>
    new Response(JSON.stringify(result, null, 2), { headers: { 'Content-Type': 'application/json; charset=utf-8' } }), key);
  assert.deepEqual(replies, [result]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.get('authorization'), 'Bearer ' + key);
  assert.deepEqual(await calls[0].json(), request);
});

test('zachowuje prawidłowe błędy JSON-RPC i odpowiedzi narzędzi', async () => {
  const rpcError = { jsonrpc: '2.0', id: 0, error: { code: -32601, message: 'Method not found' } };
  const toolError = success('x', { isError: true, content: [{ type: 'text', text: 'unauthorized' }] });
  const { replies } = await exchange([rpc(0, 'missing'), rpc('x', 'tools/call')],
    ({ id }) => Response.json(id === 0 ? rpcError : toolError));
  assert.deepEqual(replies, [rpcError, toolError]);
});

test('błędne wejście nie trafia do sieci i nie przerywa strumienia', async () => {
  const result = success('lista', { tools: [] });
  const { calls, replies } = await exchange(['', '{bad', null, [list], { ...list, id: null }, list],
    () => Response.json(result), '  ');
  assert.equal(calls.length, 1);
  assert.equal(calls[0].headers.has('authorization'), false);
  assert.deepEqual(replies.slice(0, -1).map(r => [r.id, r.error.code]), [[null, -32700], [null, -32600], [null, -32600], [null, -32600]]);
  assert.deepEqual(replies.at(-1), result);
});

test('nie odpowiada na powiadomienia i odpowiedzi klienta nawet po błędzie sieci', async () => {
  const { calls, replies } = await exchange([initialized, success(4, {})], () => { throw new Error('offline'); });
  assert.equal(calls.length, 2);
  assert.deepEqual(replies, []);
});

test('błędna wersja protokołu nie trafia do kolejnych nagłówków', async () => {
  const { calls, replies } = await exchange([init, list], ({ method }) => method === 'initialize'
    ? Response.json(success(0, { protocolVersion: '2025-11-25\r\nUnexpected: 1' }))
    : Response.json(success('lista', { tools: [] })));
  assert.equal(replies[0].id, 0);
  assert.equal(replies[0].error.code, -32000);
  assert.equal(calls[1].headers.get('mcp-protocol-version'), null);
});

const key = 'pk_test_never_log';
const body = 'PRIVATE_MESSAGE';
const send = rpc('zlecenie-123', 'tools/call', { name: 'send_sms', arguments: { text: body, idempotency_key: 'same' } });
for (const [problem, respond] of Object.entries({
  'utrata odpowiedzi': () => { throw new Error(key + body); },
  'timeout': () => { throw new DOMException(body, 'TimeoutError'); },
  'przekierowanie': () => Response.redirect('https://example.invalid/', 307),
  'błąd HTTP': () => new Response(key + body, { status: 503 }),
  'brak wyniku': () => new Response(null, { status: 202 }),
  'inny identyfikator': () => Response.json(success('other', { text: body })),
  'brak wyniku w JSON-RPC': () => Response.json({ jsonrpc: '2.0', id: send.id }),
  'wynik null': () => Response.json(success(send.id, null)),
  'niepełny JSON': () => new Response('{"jsonrpc":', { headers: { 'Content-Type': 'application/json' } }),
  'inny format': () => new Response(body, { headers: { 'Content-Type': 'text/event-stream' } }),
})) {
  test(problem + ' (jedna próba, bez ujawniania treści i klucza)', async () => {
    const { calls, replies } = await exchange([send], respond, key);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, endpoint);
    assert.equal(calls[0].redirect, 'error');
    assert.equal(replies.length, 1);
    assert.equal(replies[0].id, send.id);
    assert.equal(replies[0].error.code, -32000);
    assert.match(replies[0].error.message, /nie ponawia.*Sprawdź.*idempotency_key/);
    assert.ok(!JSON.stringify(replies).includes(key));
    assert.ok(!JSON.stringify(replies).includes(body));
  });
}

test('CLI pobiera klucz ze środowiska i wypisuje tylko JSON-RPC', () => {
  const stub = `globalThis.fetch = async (url, options) => {
    if (url !== '${endpoint}' || options.headers.Authorization !== 'Bearer ${key}') throw Error('headers');
    const { id } = JSON.parse(options.body);
    return Response.json({ jsonrpc: '2.0', id, result: { tools: [] } });
  };`;
  const cli = fileURLToPath(new URL('./stdio.mjs', import.meta.url));
  const run = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(stub), cli], {
    encoding: 'utf8', env: { PRZYPOMINAMY_API_KEY: key }, input: JSON.stringify(list) + '\n', timeout: 5000,
  });
  assert.equal(run.status, 0);
  assert.equal(run.stderr, '');
  assert.equal(run.stdout, JSON.stringify(success('lista', { tools: [] })) + '\n');
});
