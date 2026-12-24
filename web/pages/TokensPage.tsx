import { type FormEvent, useEffect, useState } from 'react';
import { CopyButton } from '../components/CopyButton.js';
import { ErrorNote } from '../components/ErrorNote.js';
import { api, type Token } from '../lib/api.js';
import { useAction } from '../lib/useAction.js';

const day = (iso: string) => new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });

export function TokensPage() {
  const [tokens, setTokens] = useState<Token[] | null>(null);
  const [newToken, setNewToken] = useState<string | null>(null);
  const loading = useAction();
  const editing = useAction();

  const load = async () => setTokens(await api.tokens());
  useEffect(() => { void loading.run(load); }, []);

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    void editing.run(async () => {
      const { token } = await api.createToken(String(new FormData(form).get('label')));
      setNewToken(token);
      form.reset();
      await load();
    });
  }

  function revoke(token: Token) {
    if (!window.confirm(`Revoke “${token.label}”? Apps using it stop working at once.`)) return;
    void editing.run(async () => {
      await api.revokeToken(token.id);
      setNewToken(null);
      await load();
    });
  }

  return (
    <main className="page">
      <h1>Connect your own assistant</h1>
      <p>Order from Claude, Cursor or any MCP client. A token acts as you, with the same diet, allergy and budget rules. It cannot change your profile.</p>

      <section aria-labelledby="create-title">
        <h2 id="create-title">1. Create a token</h2>
        <form className="inline-form" onSubmit={create}>
          <label>Name<input name="label" placeholder="Claude Desktop on my laptop" required maxLength={50} /></label>
          <button type="submit" className="button dark" disabled={editing.busy}>Create token</button>
        </form>
        {newToken && (
          <div className="new-token" role="status">
            <p><strong>Copy this now.</strong> It is not shown again after you leave this page.</p>
            <code>{newToken}</code>
            <CopyButton text={newToken} label="Copy token" />
          </div>
        )}
        <ErrorNote code={editing.error} text={editing.error === 'RATE_LIMITED' ? 'Too many tokens were created just now. Try again in a minute.' : undefined} />
      </section>

      <section aria-labelledby="connect-title">
        <h2 id="connect-title">2. Add it to your client</h2>
        <ConnectionSteps token={newToken ?? 'YOUR_TOKEN'} />
      </section>

      <section aria-labelledby="list-title">
        <h2 id="list-title">Active tokens</h2>
        <ErrorNote code={loading.error} onRetry={() => loading.run(load)} />
        {tokens?.length === 0 && <p>No tokens yet.</p>}
        <ul className="card token-list">
          {tokens?.map((token) => (
            <li key={token.id}>
              <span><strong>{token.label}</strong><br />Created {day(token.created_at)}, expires {day(token.expires_at)}</span>
              <button type="button" className="button small" disabled={editing.busy} onClick={() => revoke(token)}
                aria-label={`Revoke ${token.label}`}>Revoke</button>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}

function ConnectionSteps({ token }: { token: string }) {
  const url = `${window.location.origin}/mcp`;
  const json = (value: unknown) => JSON.stringify(value, null, 2);
  const cursor = json({ mcpServers: { twiggy: { url, headers: { Authorization: `Bearer ${token}` } } } });
  // Claude Desktop starts local programs, so mcp-remote bridges to our URL. The header value sits
  // in env because Claude Desktop on Windows breaks arguments that contain a space.
  const claude = json({
    mcpServers: {
      twiggy: {
        command: 'npx',
        args: ['-y', 'mcp-remote', url, '--header', 'Authorization:${AUTH_HEADER}'],
        env: { AUTH_HEADER: `Bearer ${token}` },
      },
    },
  });
  return (
    <div className="card clients">
      <details open>
        <summary>Claude Desktop</summary>
        <p>Open Settings, then Developer, then Edit Config. Add this, save, and restart Claude. It needs Node.js.</p>
        <pre>{claude}</pre>
        <CopyButton text={claude} label="Copy Claude config" />
      </details>
      <details>
        <summary>Cursor</summary>
        <p>Add this to <code>~/.cursor/mcp.json</code>.</p>
        <pre>{cursor}</pre>
        <CopyButton text={cursor} label="Copy Cursor config" />
      </details>
      <details>
        <summary>MCP Inspector</summary>
        <p>Run <code>npx @modelcontextprotocol/inspector</code>. Choose Streamable HTTP, enter <code>{url}</code>, and add the header <code>Authorization</code> with the value <code>Bearer {token}</code>.</p>
      </details>
    </div>
  );
}
