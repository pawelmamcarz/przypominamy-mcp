import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const json = name => JSON.parse(readFileSync(name, 'utf8'));
const manifest = json('server.json');
const gemini = json('gemini-extension.json');
const version = json('package.json').version;

test('Tag, pakiet, Registry i rozszerzenia mają tę samą wersję', () => {
  for (const other of [manifest, gemini, json('package-lock.json')]) assert.equal(other.version, version);
  assert.ok(readFileSync('smithery.yaml', 'utf8').includes('\nversion: ' + version + '\n'));
  if (process.env.GITHUB_REF_TYPE === 'tag') assert.equal(process.env.GITHUB_REF_NAME, 'v' + version);
});

test('Pełny serwer i nagłówek z poświadczeń klienta', () => {
  assert.equal(manifest.name, 'io.github.pawelmamcarz/przypominamy');
  assert.ok(manifest.description.length <= 100);
  const remote = manifest.remotes[0];
  assert.equal(remote.type, 'streamable-http');
  assert.equal(remote.url, 'https://mcp.przypominamy.com/mcp');
  assert.equal(remote.headers[0].isSecret, true);
  assert.equal(gemini.mcpServers.przypominamy.httpUrl, remote.url);
  assert.equal(gemini.mcpServers.przypominamy.headers.Authorization, 'Bearer ${PRZYPOMINAMY_API_KEY}');
});
