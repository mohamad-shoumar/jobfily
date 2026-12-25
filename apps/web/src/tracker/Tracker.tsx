import type { Application, ApplicationStage, MoveApplication } from '@jobfily/shared';
import { useEffect, useRef, useState } from 'react';
import { useFills } from '../autofill/AutofillProvider';
import { isFailure } from '../http';
import { messageFor } from '../messages';
import { Link } from '../navigation';
import { PATHS } from '../routes';
import { useEndOn401 } from '../session';
import { focusIfLost } from '../ui/focus';
import { Loading, Problem } from '../ui/states';
import { useLoad } from '../ui/use-load';
import { moveApplication, removeApplication } from './api';
import { type Column, columnsOf, optimisticMove, STAGE_NAMES } from './board';
import { TrackerCard } from './Card';

/** Your tracker: every job you saved or applied to, by where it stands (GET /me/applications). */
export function Tracker() {
  const { data, error, loading, reload } = useLoad(useFills().load);
  return (
    <div className="stack">
      <h1 className="visually-hidden">Your tracker</h1>
      {error ? (
        <Problem error={error} onRetry={reload} />
      ) : loading || data === undefined ? (
        <Loading>Loading your tracker…</Loading>
      ) : (
        <Board loaded={data} />
      )}
    </div>
  );
}

function NothingYet() {
  return (
    <section aria-label="No jobs yet" className="state-empty">
      <h2>No jobs on your tracker yet</h2>
      <p>
        Save a job from your <Link to={PATHS.shortlist}>shortlist</Link>, and follow it here from
        saved to applied to an offer.
      </p>
    </section>
  );
}

/** Where a job's story has ended: these columns start folded, under the others. */
const ENDED: ReadonlySet<ApplicationStage> = new Set(['rejected', 'closed']);

/**
 * The board. A move shows at once; when the api refuses it, the card goes back with the reason on
 * it. On a small screen one stage shows at a time.
 */
function Board({ loaded }: { loaded: Application[] }) {
  const endOn401 = useEndOn401();
  const fills = useFills();
  const [cards, setCards] = useState(loaded);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [problem, setProblem] = useState<{ jobId: string; text: string } | null>(null);
  const [said, setSaid] = useState('');
  const columns = columnsOf(cards);
  const [picked, setPicked] = useState<ApplicationStage>(
    () => columns.find((c) => c.cards.length > 0)?.stage ?? 'saved',
  );
  const [unfolded, setUnfolded] = useState<ReadonlySet<ApplicationStage>>(() => new Set([picked]));

  // The keyboard's focus goes to the card that takes a moved or removed one's place, or to the
  // stage's heading when it was the last.
  const elements = useRef(new Map<string, HTMLElement>());
  const [focus, setFocus] = useState<{ key: string; or?: ApplicationStage } | null>(null);
  useEffect(() => {
    if (!focus) return;
    const { key, or } = focus;
    if (or === undefined) elements.current.get(key)?.focus();
    // Moved by someone else, with the keyboard on it: only if the card took the focus with it.
    else focusIfLost(elements.current.get(key) ?? elements.current.get(or));
  }, [focus]);
  const keep = (key: string) => (el: HTMLElement | null) => {
    if (el) elements.current.set(key, el);
    else elements.current.delete(key);
  };
  function focusNext(card: Application) {
    const column = columns.find((c) => c.stage === card.stage)!.cards;
    const at = column.findIndex((c) => c.jobId === card.jobId);
    setFocus({ key: (column[at + 1] ?? column[at - 1])?.jobId ?? card.stage });
  }

  // The tracker read again: the extension may have marked a job applied, or another tab moved it.
  const shown = useRef(cards);
  useEffect(() => {
    shown.current = cards;
  }, [cards]);
  useEffect(
    () =>
      fills.onCards((list) => {
        const stages = new Map(shown.current.map((c) => [c.jobId, c.stage]));
        const moved = list.filter((c) => (stages.get(c.jobId) ?? c.stage) !== c.stage);
        const held = moved.find((c) =>
          elements.current.get(c.jobId)?.contains(document.activeElement),
        );
        setCards(list);
        if (moved.length > 0)
          setSaid(moved.map((c) => `${c.title} is in ${STAGE_NAMES[c.stage]}.`).join(' '));
        if (held) setFocus({ key: held.jobId, or: held.stage });
      }),
    [fills],
  );

  const without = (list: Application[], jobId: string) => list.filter((c) => c.jobId !== jobId);

  /** Shows `next` in the card's place at once (null: gone), then asks the api. */
  async function change(
    card: Application,
    next: Application | null,
    ask: () => Promise<Application | null>,
    done: string,
  ) {
    const show = (shown: Application | null) =>
      setCards((list) => [...without(list, card.jobId), ...(shown ? [shown] : [])]);
    focusNext(card);
    show(next);
    setProblem(null);
    setBusy((ids) => new Set(ids).add(card.jobId));
    try {
      const kept = await ask();
      if (kept) fills.learnCard(kept);
      else fills.forget(card.jobId);
      show(kept);
      setSaid(done);
    } catch (error) {
      endOn401(error);
      if (isFailure(error, 'not_found')) {
        show(null);
        fills.forget(card.jobId);
        setSaid(`${card.title} is no longer on your tracker.`);
      } else {
        show(card);
        setSaid('');
        setProblem({ jobId: card.jobId, text: messageFor(error) });
      }
    } finally {
      setBusy((ids) => new Set([...ids].filter((id) => id !== card.jobId)));
    }
  }

  const move = (card: Application, to: MoveApplication) =>
    change(
      card,
      optimisticMove(card, to, new Date()),
      () => moveApplication(card.jobId, to),
      `${card.title} is in ${STAGE_NAMES[to.stage]}.`,
    );
  const remove = (card: Application) =>
    change(
      card,
      null,
      () => removeApplication(card.jobId, card.stage).then(() => null),
      `${card.title} is off your tracker.`,
    );

  const unfold = (stage: ApplicationStage, open: boolean) =>
    setUnfolded((stages) => {
      const next = new Set(stages);
      if (open) next.add(stage);
      else next.delete(stage);
      return next;
    });

  const list = (column: Column) =>
    column.cards.length === 0 ? (
      <p className="tracker-none">None</p>
    ) : (
      <ul className="tracker-cards">
        {column.cards.map((card) => (
          <TrackerCard
            key={card.jobId}
            application={card}
            busy={busy.has(card.jobId)}
            problem={problem?.jobId === card.jobId ? problem.text : null}
            onMove={(to) => void move(card, to)}
            onRemove={() => void remove(card)}
            cardRef={keep(card.jobId)}
          />
        ))}
      </ul>
    );

  return (
    <>
      <p role="status" aria-label="Tracker" className={said ? 'tracker-said' : 'visually-hidden'}>
        {said}
      </p>
      {cards.length === 0 ? (
        <NothingYet />
      ) : (
        <>
          <div role="group" aria-label="Stage" className="tracker-picks">
            {columns.map((c) => (
              <button
                key={c.stage}
                type="button"
                aria-pressed={c.stage === picked}
                onClick={() => {
                  setPicked(c.stage);
                  unfold(c.stage, true);
                }}
              >
                {c.name} <span className="tracker-count">{c.cards.length}</span>
              </button>
            ))}
          </div>
          <div className="tracker-board">
            {columns.map((c) => {
              const folds = ENDED.has(c.stage);
              const open = !folds || unfolded.has(c.stage);
              return (
                <section
                  key={c.stage}
                  aria-label={c.name}
                  className={[
                    'tracker-column',
                    folds ? 'ended' : '',
                    c.stage === picked ? 'picked' : '',
                  ]
                    .filter(Boolean)
                    .join(' ')}
                >
                  <h2 ref={keep(c.stage)} tabIndex={-1} className="tracker-stage">
                    {folds ? (
                      <button
                        type="button"
                        className="tracker-fold"
                        aria-expanded={open}
                        onClick={() => unfold(c.stage, !open)}
                      >
                        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
                        {c.name} <span className="tracker-count">{c.cards.length}</span>
                      </button>
                    ) : (
                      <>
                        {c.name} <span className="tracker-count">{c.cards.length}</span>
                      </>
                    )}
                  </h2>
                  {open && list(c)}
                </section>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
