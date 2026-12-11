import { buildCommand, installIn } from '../extension/browser';
import { CopyButton } from '../pages/McpSteps';
import { SOURCE_CODE_URL } from '../site';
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

/**
 * How to load the extension, until it is in the Chrome Web Store. This dialog is the one place with
 * the steps: they need this Jobfily's own address.
 */
function Steps() {
  return (
    <>
      <p className="small muted">
        It works on Greenhouse, Lever, Ashby and Workable forms, reads no other site unless you
        allow one, and tells Jobfily how many questions it filled and which are left for you.
      </p>
      <p>
        It is not in the Chrome Web Store yet, so you build it from Jobfily&rsquo;s source code and
        load it yourself. Edge, Brave and Arc can load it too. You need git, Node 26 and pnpm 9.
      </p>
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

/** Autofill without the extension: what it does, and how to load it, or why this browser cannot. */
export function InstallDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const where = installIn(navigator);
  return (
    <Modal
      open={open}
      onClose={onClose}
      wide={where === 'yes'}
      title={where === 'yes' ? 'Install the extension' : CANNOT[where]}
    >
      <WhatItDoes />
      {where === 'yes' ? (
        <Steps />
      ) : (
        <p>
          It runs in Chrome, Edge, Brave or Arc on a computer, not{' '}
          {where === 'phone' ? 'on phones and tablets' : 'in this browser'}. Open Jobfily there to
          use it; how each fill went shows here too.
        </p>
      )}
      <div className="actions">
        {where === 'yes' && (
          <button type="button" className="primary" onClick={() => window.location.reload()}>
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
