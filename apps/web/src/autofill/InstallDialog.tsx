import { useId } from 'react';
import { buildCommand, installIn } from '../extension/browser';
import { CopyButton } from '../pages/McpSteps';
import { EXTENSION_STORE_URL, SOURCE_CODE_URL } from '../site';
import { Modal } from '../ui/Modal';

/** The button where the extension cannot be loaded, and its dialog's heading. */
export const CANNOT = {
  phone: 'Autofill needs a computer',
  other_browser: 'Autofill needs Chrome',
} as const;

/** One command on a line of its own, to copy. */
function Command({ children }: { children: string }) {
  return (
    <div className="copy-row">
      <code className="code-box">{children}</code>
      <CopyButton text={children} label="Copy" />
    </div>
  );
}

const WhatItDoes = () => (
  <p>
    The Jobfily extension opens a job&rsquo;s application form in a new tab and fills it from your
    answers and your CV. It never submits: you read the form and press Submit yourself.
  </p>
);

const Sites = () => (
  <p className="small muted">
    It works on Greenhouse, Lever, Ashby and Workable forms, reads no other site unless you allow
    one, and tells Jobfily how many questions it filled and which are left for you.
  </p>
);

/**
 * How to build and load the extension from source. This dialog is the one place with the steps:
 * they need this Jobfily's own address.
 */
function Steps({ inStore }: { inStore: boolean }) {
  return (
    <>
      {inStore ? (
        <p>Edge, Brave and Arc can load it too. You need git, Node 26 and pnpm 9.</p>
      ) : (
        <p>
          It is not in the Chrome Web Store yet, so you build it from Jobfily&rsquo;s source code
          and load it yourself. Edge, Brave and Arc can load it too. You need git, Node 26 and pnpm
          9.
        </p>
      )}
      <ol className="steps install-steps">
        <li>
          Get the source code, then open its folder in a terminal.
          {SOURCE_CODE_URL !== null && <Command>{`git clone ${SOURCE_CODE_URL}`}</Command>}
        </li>
        <li>
          Install what it needs, then build the extension for this address.
          <Command>pnpm install</Command>
          <Command>{buildCommand(window.location.origin, navigator.userAgent)}</Command>
        </li>
        <li>
          Open <code className="code-inline">chrome://extensions</code> in a new tab and switch on{' '}
          <strong>Developer mode</strong>.
        </li>
        <li>
          Click <strong>Load unpacked</strong> and choose the folder{' '}
          <code className="code-inline">apps/extension/dist</code>.
        </li>
        <li>
          Come back here and reload this page: it sees the extension only then. Click Autofill
          again, and connect the extension to your account when asked.
        </li>
      </ol>
    </>
  );
}

/** The store's page, then the steps to build it, folded away: most people need the button only. */
function FromStore({ url }: { url: string }) {
  const yourself = useId();
  return (
    <>
      <p>
        <a className="button primary" href={url} target="_blank" rel="noopener noreferrer">
          Add to Chrome
        </a>
      </p>
      <p>
        Joblify&rsquo;s page in the Chrome Web Store opens in a new tab: add the extension there. It
        works in Chrome, Edge, Brave and Arc. Then come back here, reload this page, click Autofill
        again, and connect the extension to your account when asked.
      </p>
      <details className="install-yourself" aria-labelledby={yourself}>
        <summary id={yourself}>Or build it yourself</summary>
        <Steps inStore />
      </details>
    </>
  );
}

/**
 * Autofill without the extension: what it does, and how to install it, or why this browser cannot.
 * `storeUrl` is the extension's page in the Chrome Web Store, once it is there.
 */
export function InstallDialog({
  open,
  onClose,
  storeUrl = EXTENSION_STORE_URL,
}: {
  open: boolean;
  onClose: () => void;
  storeUrl?: string | null;
}) {
  const where = installIn(navigator);
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide={where === 'yes'}
      title={where === 'yes' ? 'Install the extension' : CANNOT[where]}
    >
      <WhatItDoes />
      {where === 'yes' && <Sites />}
      {where === 'yes' && storeUrl !== null && <FromStore url={storeUrl} />}
      {where === 'yes' && storeUrl === null && <Steps inStore={false} />}
      {where !== 'yes' && (
        <p>
          It runs in Chrome, Edge, Brave or Arc on a computer, not{' '}
          {where === 'phone' ? 'on phones and tablets' : 'in this browser'}. Open Jobfily there to
          use it; how each fill went shows here too.
        </p>
      )}
      <div className="actions">
        {where === 'yes' && (
          <button
            type="button"
            // The store's button is the one to press first.
            className={storeUrl === null ? 'primary' : undefined}
            onClick={() => window.location.reload()}
          >
            Reload this page
          </button>
        )}
        <button type="button" onClick={onClose}>
          Close
        </button>
      </div>
    </Modal>
  );
}
