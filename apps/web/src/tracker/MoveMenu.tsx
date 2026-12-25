import type { ApplicationStage } from '@jobfily/shared';
import { useId, useRef, useState } from 'react';
import { moveChoices } from './board';

/**
 * Move: a button that opens the other stages as plain buttons, for the keyboard, a mouse and touch
 * alike. Not a select: on some systems its arrow keys would move the card at every step. Escape, or
 * leaving the list, closes it.
 */
export function MoveMenu({
  stage,
  disabled,
  onMove,
}: {
  stage: ApplicationStage;
  disabled: boolean;
  onMove: (stage: ApplicationStage) => void;
}) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const listId = useId();
  return (
    <div
      className="move"
      onBlur={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return;
        setOpen(false);
        button.current?.focus();
      }}
    >
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        disabled={disabled}
        // Safari does not focus a clicked button, and the list closes when focus leaves it.
        onClick={(event) => {
          event.currentTarget.focus();
          setOpen(!open);
        }}
      >
        Move
        <span aria-hidden="true" className="move-arrow">
          ▾
        </span>
      </button>
      <ul id={listId} className="move-list" aria-label="Move to" hidden={!open}>
        {moveChoices(stage).map((choice) => (
          <li key={choice.stage}>
            <button
              type="button"
              // Keeps the focus inside the list while it is pressed (Safari again).
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setOpen(false);
                onMove(choice.stage);
              }}
            >
              {choice.label}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
