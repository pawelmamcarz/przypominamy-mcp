#!/usr/bin/env node
// Adapter dla klientów MCP obsługujących stdio. Narzędzia i ich schematy publikuje serwer.
import { once } from 'node:events';
import { realpathSync } from 'node:fs';
import { createInterface } from 'node:readline';

const endpoint = 'https://mcp.przypominamy.com/mcp';
const failure = 'Brak potwierdzenia z serwera MCP. Adapter nie ponawia żądań automatycznie. Sprawdź wynik operacji w historii lub panelu przed kolejną próbą. Po utracie odpowiedzi nie zmieniaj idempotency_key.';

function error(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } };
}

function isResponse(message) {
  if (message?.jsonrpc !== '2.0' || 'method' in message) return false;
  if ('error' in message) {
    return !('result' in message) && Number.isInteger(message.error?.code) && typeof message.error.message === 'string';
  }
  return message.result !== null && typeof message.result === 'object' && !Array.isArray(message.result);
}

export async function serve({ input, output, apiKey, fetcher }) {
  const headers = {
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  };
  if (apiKey?.trim()) headers.Authorization = 'Bearer ' + apiKey.trim();

  async function forward(line) {
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      return error(null, -32700, 'Nieprawidłowy JSON.');
    }

    const request = typeof message?.method === 'string';
    const notification = request && !Object.hasOwn(message, 'id');
    const id = message?.id;
    if (message?.jsonrpc !== '2.0' ||
        (!notification && typeof id !== 'string' && !Number.isSafeInteger(id)) ||
        (request ? ('result' in message || 'error' in message) : !isResponse(message))) {
      return error(null, -32600, 'Nieprawidłowa wiadomość JSON-RPC.');
    }

    // Statyczny adres i jedno żądanie. Nawet przy awarii bramka mogła przyjąć wysyłkę.
    const expectsReply = request && !notification;
    if (message.method === 'initialize') delete headers['MCP-Protocol-Version'];
    try {
      const response = await fetcher(endpoint, {
        method: 'POST', headers: { ...headers }, body: line,
        redirect: 'error', signal: AbortSignal.timeout(60_000),
      });
      if (!expectsReply || !response.ok || !/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') ?? '')) {
        await response.body?.cancel();
        if (expectsReply) return error(id, -32000, failure);
        return;
      }

      const reply = await response.json();
      if (!isResponse(reply) || reply.id !== id) return error(id, -32000, failure);
      if (message.method === 'initialize' && !reply.error) {
        const version = reply.result?.protocolVersion;
        if (typeof version !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(version)) return error(id, -32000, failure);
        headers['MCP-Protocol-Version'] = version;
      }
      return reply;
    } catch {
      // Komunikat transportu może zawierać nagłówki albo treść. Nie przekazuj go klientowi.
      if (expectsReply) return error(id, -32000, failure);
    }
  }

  // Kolejność ma znaczenie dla negocjacji wersji przy initialize.
  const lines = createInterface({ input, crlfDelay: Infinity });
  for await (const line of lines) {
    if (!line.trim()) continue;
    const reply = await forward(line);
    if (reply && !output.write(JSON.stringify(reply) + '\n')) await once(output, 'drain');
  }
}

// npm może uruchomić program przez dowiązanie symboliczne.
if (import.meta.main ?? (process.argv[1] && realpathSync(process.argv[1]) === import.meta.filename)) {
  process.stdout.on('error', () => process.exit(1));
  await serve({
    input: process.stdin, output: process.stdout,
    apiKey: process.env.PRZYPOMINAMY_API_KEY, fetcher: fetch,
  }).catch(() => { process.exitCode = 1; });
}
