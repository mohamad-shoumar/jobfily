import { type ReactNode, useEffect, useId, useRef } from 'react';
import { focusIfLost } from './focus';

/**
 * A panel that slides over the page from the right (full width on a phone), as a modal dialog: the
 * page behind it is dimmed and out of reach, Escape or a click on the dimmed page closes it, and
 * the browser puts the keyboard's focus back where it was. `onClose` is called however it closes.
 */
export function Drawer({
  open,
  title,
  shows,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  /** The drawer's heading, which also names the dialog. */
  title: ReactNode;
  /** What it shows now: when that changes, a button with the keyboard's focus may be gone. */
  shows?: string;
  onClose: () => void;
  children: ReactNode;
  /** Actions kept in view at the bottom, outside the scrolling part. */
  footer?: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const pressedOutside = useRef(false);
  const titleId = useId();

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
    } else if (!open && d.open) {
      if (typeof d.close === 'function') d.close();
      else d.removeAttribute('open');
    }
  }, [open]);

  // What it shows changed, and the button that had the keyboard's focus is gone.
  useEffect(() => {
    if (open) focusIfLost(close.current);
  }, [open, title, shows]);

  return (
    <dialog
      ref={dialog}
      className="drawer"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
      onMouseDown={(event) => {
        pressedOutside.current = event.target === dialog.current;
      }}
      onClick={(event) => {
        // A click on the dialog itself, not its content, is a click on the dimmed page; one that
        // began inside (selecting text, released outside) is not.
        if (event.target === dialog.current && pressedOutside.current) onClose();
      }}
    >
      {open && (
        <>
          <header className="drawer-head">
            <h2 id={titleId}>{title}</h2>
            <button
              ref={close}
              type="button"
              className="drawer-close"
              aria-label="Close"
              onClick={onClose}
            >
              <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24">
                <path d="M6 6l12 12M18 6L6 18" stroke="currentColor" strokeWidth="2" />
              </svg>
            </button>
          </header>
          {children}
          {footer && <footer className="drawer-foot">{footer}</footer>}
        </>
      )}
    </dialog>
  );
}
