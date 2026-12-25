import { type FormEvent, type ReactNode, type Ref, useEffect, useRef } from 'react';
import { Problem } from '../ui/states';
import { STEP_NAMES, STEPS, type Step } from './flow';

/** The steps along the top: done ones ticked, the current one underlined. */
export function StepTrail({ step }: { step: Step }) {
  const at = STEPS.indexOf(step);
  return (
    <ol aria-label="Steps" className="step-trail">
      {STEPS.map((s, i) => (
        <li
          key={s}
          className={i < at ? 'done' : i === at ? 'current' : undefined}
          aria-current={i === at ? 'step' : undefined}
        >
          <span aria-hidden="true">{i < at ? '✓' : i + 1}</span> {STEP_NAMES[s]}
          {i < at && <span className="visually-hidden"> (done)</span>}
        </li>
      ))}
    </ol>
  );
}

/**
 * One step: what it asks in big type, a short line under it when needed, the step's own fields,
 * and Continue (Enter),
 * Skip when the step is optional, and Back. The heading takes the keyboard's focus as the step
 * opens, so a screen reader starts at the question.
 */
export function StepFrame({
  step,
  title,
  lead,
  children,
  onSubmit,
  submitLabel = 'Continue',
  busy = false,
  problem = null,
  note = null,
  onSkip,
  onBack,
  extraActions,
  submitRef,
}: {
  step: Step;
  title: string;
  lead?: ReactNode;
  children: ReactNode;
  onSubmit?: () => void;
  submitLabel?: string;
  busy?: boolean;
  problem?: unknown;
  /** What to put right before Continue works. */
  note?: string | null;
  onSkip?: () => void;
  onBack?: () => void;
  extraActions?: ReactNode;
  /** Continue itself, so a dialog it opened can give it the keyboard back. */
  submitRef?: Ref<HTMLButtonElement>;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, [step]);
  const number = STEPS.indexOf(step) + 1;

  function submit(event: FormEvent) {
    event.preventDefault();
    onSubmit?.();
  }

  return (
    <div className="welcome-main">
      <form className="welcome-step" onSubmit={submit} aria-labelledby={`step-${step}`} noValidate>
        <div className="welcome-head">
          <p className="eyebrow">
            Step {number} of {STEPS.length} · {STEP_NAMES[step]}
          </p>
          <h1
            id={`step-${step}`}
            ref={heading}
            tabIndex={-1}
            className="welcome-title"
            onKeyDown={(e) => {
              // A heading does not send its form by itself. A key still held down from the step
              // before is not a new press.
              if (e.key === 'Enter' && !e.repeat && !busy)
                e.currentTarget.closest('form')?.requestSubmit();
            }}
          >
            {title}
          </h1>
          {lead && <p className="lead">{lead}</p>}
        </div>
        {children}
        {note && (
          <p role="alert" className="notice notice-warning">
            {note}
          </p>
        )}
        {problem !== null && <Problem error={problem} />}
        <div className="step-actions">
          {onSubmit && (
            <button
              type="submit"
              className="primary"
              disabled={busy}
              aria-busy={busy}
              ref={submitRef}
            >
              {submitLabel} <span aria-hidden="true">→</span>
            </button>
          )}
          {extraActions}
          {onSkip && (
            <button type="button" className="quiet" onClick={onSkip} disabled={busy}>
              Skip for now
            </button>
          )}
          {onBack && (
            <button type="button" className="quiet back" onClick={onBack} disabled={busy}>
              <span aria-hidden="true">←</span> Back
            </button>
          )}
        </div>
        {onSubmit && (
          <p className="small muted keys" aria-hidden="true">
            <kbd>Enter</kbd> continues
          </p>
        )}
      </form>
    </div>
  );
}

/** A question answered with one tap: radio buttons drawn as a row of pills. */
export function Choice<T extends string>({
  legend,
  hint,
  options,
  value,
  onChange,
}: {
  legend: string;
  hint?: string;
  options: readonly { value: T; label: string }[];
  value: T | null | undefined;
  onChange: (value: T) => void;
}) {
  const name = `choice-${legend.replace(/\W+/g, '-').toLowerCase()}`;
  return (
    <fieldset className="question">
      <legend>
        <span className="question-text">{legend}</span>
        {hint && <span className="question-hint">{hint}</span>}
      </legend>
      <div className="segmented">
        {options.map((o) => (
          <label key={o.value}>
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={value === o.value}
              onChange={() => onChange(o.value)}
            />
            <span>{o.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export const YES_NO = [
  { value: 'yes', label: 'Yes' },
  { value: 'no', label: 'No' },
] as const;

/** A yes/no answer as the radio value, and back. */
export const ynValue = (b: boolean | null | undefined): 'yes' | 'no' | null =>
  b === true ? 'yes' : b === false ? 'no' : null;
export const ynBool = (v: 'yes' | 'no'): boolean => v === 'yes';
