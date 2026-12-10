import type { Field, ProfileResponse } from '@jobfily/shared';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { useEndOn401 } from '../session';
import { Modal } from '../ui/Modal';
import { Problem } from '../ui/states';
import { patchProfile } from './api';
import { soonText, soonView } from './flow';

/** The dialog's inside, made afresh each time it opens, so a past error or "done" is not kept. */
function SoonBody({
  field,
  email,
  profile,
  onSaved,
  onClose,
}: {
  field: Field;
  email: string;
  profile: ProfileResponse;
  onSaved: (profile: ProfileResponse) => void;
  onClose: () => void;
}) {
  const endOn401 = useEndOn401();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const [justAsked, setJustAsked] = useState(false);
  const close = useRef<HTMLButtonElement>(null);
  const view = soonView(profile, field, justAsked);
  const { text } = soonText(field, email, view);

  // The button that was pressed is gone once it is done: the keyboard moves to Close.
  useEffect(() => {
    if (view === 'done') close.current?.focus();
  }, [view]);

  async function ask() {
    setBusy(true);
    setProblem(null);
    try {
      onSaved(await patchProfile({ field, notifyWhenFieldOpens: true }));
      setJustAsked(true);
    } catch (error) {
      endOn401(error);
      setProblem(error);
    } finally {
      setBusy(false);
    }
  }

  if (view !== 'offer')
    return (
      <>
        <p role="status" className="break">
          {text}
        </p>
        <div className="actions">
          <button type="button" className="primary" ref={close} onClick={onClose} data-autofocus>
            Close
          </button>
        </div>
      </>
    );
  return (
    <>
      <p>{text}</p>
      <p className="muted break">
        We would write to <strong>{email}</strong>, once.
      </p>
      {problem !== null && <Problem error={problem} />}
      <div className="actions">
        <button
          type="button"
          className="primary"
          disabled={busy}
          aria-busy={busy}
          onClick={() => void ask()}
          data-autofocus
        >
          Email me when it opens
        </button>
        <button type="button" onClick={onClose}>
          Pick another field
        </button>
      </div>
    </>
  );
}

/**
 * Shown on Continue when the field picked has no jobs yet (it is saved first): it says so and
 * offers one email, to the signed-in address, when that field opens. Asked before for the same
 * field, it says so instead of offering again.
 */
export function FieldSoon({
  field,
  email,
  profile,
  onSaved,
  onClose,
  returnFocus,
}: {
  /** The field picked; null when the dialog is closed. */
  field: Field | null;
  email: string;
  profile: ProfileResponse;
  onSaved: (profile: ProfileResponse) => void;
  onClose: () => void;
  returnFocus: RefObject<HTMLElement | null>;
}) {
  return (
    <Modal
      open={field !== null}
      title={field ? soonText(field, email, 'offer').heading : ''}
      onClose={onClose}
      returnFocus={returnFocus}
    >
      {field && (
        <SoonBody
          key={field}
          field={field}
          email={email}
          profile={profile}
          onSaved={onSaved}
          onClose={onClose}
        />
      )}
    </Modal>
  );
}
