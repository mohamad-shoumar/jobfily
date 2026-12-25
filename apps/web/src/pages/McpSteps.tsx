import { useState } from 'react';
import { claudeCodeCommand, mcpUrl } from './mcp-url';

/** Copies a text, and says so. Nothing happens where the browser does not allow it. */
export function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="quiet"
      onClick={() =>
        void navigator.clipboard?.writeText(text).then(
          () => setCopied(true),
          () => setCopied(false),
        )
      }
    >
      {copied ? 'Copied' : label}
    </button>
  );
}

/**
 * How to add Joblify to an assistant as a remote MCP server (README, ADR 014). The address is this
 * page's own origin with /api/mcp.
 */
export function McpSteps() {
  const origin = window.location.origin;
  const url = mcpUrl(origin);
  return (
    <div className="stack">
      <p>
        Joblify is a remote MCP server with its own sign-in. Add it to your assistant and sign in
        once, on the plan you already pay for. No API keys. Then you can ask it to:
      </p>
      <ul className="steps">
        <li>search your shortlist, read a job&rsquo;s ad, change your filters and hide jobs;</li>
        <li>save jobs to your tracker and move them, say to applied;</li>
        <li>read your CV and fill in your work history from it;</li>
        <li>
          draft answers for a job&rsquo;s application form. Autofill, the browser extension, fills
          them in; you check them and submit.
        </li>
      </ul>
      <div className="copy-row">
        <code aria-label="MCP address" className="code-box">
          {url}
        </code>
        <CopyButton text={url} label="Copy the address" />
      </div>
      <ul className="steps">
        <li>
          <strong>Claude</strong> (claude.ai, Claude Desktop): open{' '}
          <a href="https://claude.ai/customize/connectors" rel="noreferrer noopener">
            your connectors
          </a>
          , choose <em>Add</em>, then <em>Add custom connector</em>, paste the address and continue.
          Then <em>Connect</em>, and allow Joblify on its consent page.
        </li>
        <li>
          <strong>Claude Code</strong>: run{' '}
          <code className="code-inline">{claudeCodeCommand(origin)}</code>
        </li>
        <li>
          <strong>ChatGPT</strong>: at{' '}
          <a href="https://chatgpt.com/plugins" rel="noreferrer noopener">
            chatgpt.com/plugins
          </a>
          , choose the plus button, then <em>Add custom MCP server</em>, with the address above and
          OAuth as the authentication. Your account or workspace settings decide whether you may add
          one; on ChatGPT&rsquo;s Free, Plus and Pro plans this needs Joblify to pass OpenAI&rsquo;s
          app review first.
        </li>
        <li>
          <strong>Other MCP clients</strong> work the same way: give them the address; Joblify asks
          you to sign in and allow them.
        </li>
      </ul>
      <p className="small muted">
        Assistants connect from their own servers, so this works only when Joblify is on a public
        https address. The assistants&rsquo; menus change often, so these steps may lag behind them.
        Your account page lists the assistants you connected, and disconnects any of them at once.
      </p>
    </div>
  );
}
