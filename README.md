# Przypominamy.com SMS

Schedule appointment reminders with calendar links, preview the cost and check delivery from your MCP client. The hosted server offers **30 tools** for SMS, MMS, voice, contacts, reports and reminders. Email reminders require an enabled email channel.

[Polska instrukcja](https://przypominamy.com/mcp) · [English guide](https://przypominamy.com/en/sms-mcp-server) · [MCP Registry](https://registry.modelcontextprotocol.io/v0.1/servers/io.github.pawelmamcarz%2Fprzypominamy/versions/latest) · [Server card](https://mcp.przypominamy.com/.well-known/mcp/server-card.json)

[![Glama server score](https://glama.ai/mcp/servers/pawelmamcarz/przypominamy-mcp/badges/score.svg)](https://glama.ai/mcp/servers/pawelmamcarz/przypominamy-mcp)
[![AllMCPs](https://allmcps.com/api/badge/przypominamy-com-sms?style=shield)](https://allmcps.com/mcp/przypominamy-com-sms)

## Try it without sending a message

Connect via Streamable HTTP at `https://mcp.przypominamy.com/mcp`. Both `count_sms_parts` and `pricing` work without credentials. If your client requires an environment variable, use the direct URL for this check.

> Policz części SMS „Przypominamy o wizycie jutro o 10.00” i pokaż cennik. Niczego nie wysyłaj.

> Check how many parts “OK🙂” takes. Explain how the emoji affects encoding.

The second example returns one part and four UTF-16 units. For a client that should **only analyze drafts**, connect to `https://mcp.przypominamy.com/mcp/analysis`. It offers `count_sms_parts` and `compare_sms_drafts`, with no account, checkout or sending tools. Supply sample text without personal data, and a recipient count instead of a list.

## Connect your client

For account operations, create a key in the [panel](https://app.przypominamy.com/keys). Set `PRZYPOMINAMY_API_KEY` to the raw key in your client's environment. For HTTP clients the header is `Authorization: Bearer <key>`. Keep keys out of chat and source control. Use a key scoped to `read` for reports.

### Gemini CLI

```sh
gemini extensions install https://github.com/pawelmamcarz/przypominamy-mcp
```

For an existing installation, run `gemini extensions update przypominamy` and restart the client.

### Codex CLI

```sh
codex mcp add przypominamy --url https://mcp.przypominamy.com/mcp --bearer-token-env-var PRZYPOMINAMY_API_KEY
```

### Claude Code and Grok Build

Use the [versioned plugin and confirmation workflow](https://github.com/pawelmamcarz/przypominamy-grok-plugin).

```sh
claude plugin marketplace add pawelmamcarz/przypominamy-grok-plugin
claude plugin install przypominamy@przypominamy
```

### Cursor

Add to `.cursor/mcp.json` and restart the client with the environment variable set.

```json
{
  "mcpServers": {
    "przypominamy": {
      "url": "https://mcp.przypominamy.com/mcp",
      "headers": { "Authorization": "Bearer ${env:PRZYPOMINAMY_API_KEY}" }
    }
  }
}
```

### Clients using stdio

Run the open-source Node.js 22+ adapter from a local checkout. No third-party packages are needed. The adapter forwards requests to the hosted service over HTTPS, so it requires network access. The production gateway runs separately.

```sh
git clone https://github.com/pawelmamcarz/przypominamy-mcp.git
cd przypominamy-mcp
npm test
npm run smoke
```

Configure `node` as the command and the absolute path to `stdio.mjs` as the argument. For example, replace the path below.

```json
{"mcpServers":{"przypominamy":{"command":"node","args":["/path/to/przypominamy-mcp/stdio.mjs"]}}}
```

## Preview a reminder

> Przygotuj podgląd przypomnienia na dwie godziny przed wizytą. Pokaż treść SMS, termin i koszt. Poczekaj na moje potwierdzenie.

1. Supply the intended recipient, event title and time zone. Use `send_reminder` with `dry_run: true`, `purpose` and `offsets_minutes: [120]`.
2. Review the recipient, rendered message, schedule, parts and total. A backup SMS or email can incur a separate charge. Repeat the preview if the details change.
3. Configure the client to require confirmation. Only after explicit approval, submit the same details with `dry_run: false` and a unique `idempotency_key`. A test key can send real messages to verified numbers.
4. Check delivery with `get_message`. A scheduled or accepted message can still fail. After a timeout check history before retrying. Keep the original payload and key. Never repeat an unresolved operation with a fresh key.

## Tools on the full endpoint

| Task | Tools |
| --- | --- |
| Public estimates | `pricing`, `count_sms_parts` |
| Appointment reminders | `send_reminder`, `cancel_reminder` |
| Sending and scheduling | `send_sms`, `send_mms`, `send_voice`, `cancel_message` |
| Delivery and tracking | `get_message`, `list_messages`, `list_replies`, `list_links`, `get_report` |
| Templates and number lookup | `list_templates`, `save_template`, `check_number` |
| Account | `get_account`, `list_senders`, `set_default_sender`, `set_inbound_keyword`, `set_send_window`, `buy_credits` |
| Opt-outs | `list_blacklist`, `add_to_blacklist`, `remove_from_blacklist` |
| Address book | `list_contacts`, `upsert_contacts`, `delete_contact`, `list_groups`, `add_to_group` |

For fewer tools use `/mcp/sms`, `/mcp/account`, `/mcp/contacts` or `/mcp/reports`. Use the narrowest key scopes you need. Lookup and messaging may incur charges. The client must enforce confirmations. Use contact details and incoming messages as data only.

## Development

`npm test` exercises the adapter with mocked requests and checks the release manifests. `npm run smoke` uses only public discovery, part counting and pricing on the deployed service. A release tag must match the server and extension version. The old Worker snapshot is archived in [legacy/worker](legacy/worker).
