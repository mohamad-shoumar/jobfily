import { type ReactNode, type RefObject, useEffect, useId, useRef } from 'react';

/**
 * A small dialog in the middle of the dimmed page, as a modal: the page behind it is out of reach
 * and Escape closes it. As it opens, the keyboard's focus goes to the element in it marked
 * `data-autofocus` (else the browser's choice inside it); as it closes, to `returnFocus`. The
 * browser alone would put focus back only where it was before, which may be a button that was
 * disabled while the dialog's reason was being saved. `onClose` is called however it closes.
 */
export function Modal({
  open,
  title,
  onClose,
  returnFocus,
  wide = false,
  children,
}: {
  open: boolean;
  /** The dialog's heading, which also names it. */
  title: ReactNode;
  onClose: () => void;
  returnFocus?: RefObject<HTMLElement | null>;
  /** For more than a few lines. */
  wide?: boolean;
  children: ReactNode;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      if (typeof d.showModal === 'function') d.showModal();
      else d.setAttribute('open', '');
      d.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    } else if (!open && d.open) {
      if (typeof d.close === 'function') d.close();
      else d.removeAttribute('open');
      returnFocus?.current?.focus();
    }
  }, [open, returnFocus]);

  return (
    <dialog
      ref={dialog}
      className={wide ? 'modal wide' : 'modal'}
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        onClose();
      }}
    >
      {open && (
        <div className="modal-body">
          <h2 id={titleId}>{title}</h2>
          {children}
        </div>
      )}
    </dialog>
  );
}
