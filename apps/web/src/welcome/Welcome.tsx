import type {
  Field,
  MeResponse,
  ProfileAnswers,
  ProfilePatchInput,
  ProfileResponse,
  SavedFiltersResponse,
} from '@jobfily/shared';
import { useCallback, useEffect, useRef, useState } from 'react';
import { getConnections } from '../identity/api';
import { isAssistant } from '../identity/connections';
import { getSavedFilters, saveFilters } from '../me/api';
import { navigate, useLeaveWarning } from '../navigation';
import { claudeCodeCommand, mcpUrl } from '../pages/mcp-url';
import { CopyButton } from '../pages/McpSteps';
import { PATHS } from '../routes';
import { useEndOn401 } from '../session';
import { Loading, Problem } from '../ui/states';
import { deleteResume, getProfile, patchProfile, RESUME_DOWNLOAD, uploadResume } from './api';
import { browserTimeZone } from './countries';
import { FieldSoon } from './FieldSoon';
import { StepFrame, StepTrail } from './Frame';
import {
  type AnswersForm,
  AnswersFields,
  ContactFields,
  CountriesFields,
  FieldTiles,
  fileProblem,
  HomeFields,
  ResumeDrop,
} from './Steps';
import {
  filtersForCountries,
  isSupported,
  nextStep,
  previousStep,
  startingFilters,
  type Step,
  stepFrom,
  wholeNumber,
} from './flow';

/** The address of a step; kept in the address bar so a reload stays on it. */
const stepPath = (step: Step) => `${PATHS.welcome}?step=${step}`;

const numberText = (n: number | null | undefined) =>
  n === null || n === undefined ? '' : String(n);

function answersFormOf(answers: ProfileAnswers): AnswersForm {
  const pay = answers.pay ?? {};
  return {
    work: answers.work ?? {},
    background: answers.background ?? {},
    pay,
    voluntary: answers.voluntary ?? {},
    notes: answers.notes,
    payText: {
      ask: numberText(pay.ask),
      floor: numberText(pay.floor),
      current: numberText(pay.current),
    },
  };
}

/** Whether an assistant is connected, asked again on Check again. */
function AssistantStatus() {
  const [state, setState] = useState<'asking' | 'none' | 'connected' | 'failed'>('asking');
  const [names, setNames] = useState<string[]>([]);
  const load = useCallback(
    () =>
      getConnections().then(
        ({ connections }) => {
          const live = connections.filter((c) => !c.expired && isAssistant(c));
          setNames(live.map((c) => c.clientName ?? 'An assistant'));
          setState(live.length > 0 ? 'connected' : 'none');
        },
        () => setState('failed'),
      ),
    [],
  );
  const ask = () => {
    setState('asking');
    void load();
  };
  useEffect(() => {
    void load();
  }, [load]);
  return (
    <p role="status" className={state === 'connected' ? 'assistant-status on' : 'assistant-status'}>
      <span className="dot" aria-hidden="true" />
      <span>
        {state === 'asking' && 'Checking…'}
        {state === 'none' && 'No assistant connected yet.'}
        {state === 'connected' && `Connected: ${names.join(', ')}.`}
        {state === 'failed' && 'Could not check right now.'}
      </span>
      <button type="button" className="quiet" onClick={ask} disabled={state === 'asking'}>
        Check again
      </button>
    </p>
  );
}

function AssistantStep() {
  const origin = window.location.origin;
  const url = mcpUrl(origin);
  return (
    <div className="stack-lg">
      <div className="copy-row">
        <code aria-label="MCP address" className="code-box">
          {url}
        </code>
        <CopyButton text={url} label="Copy" />
      </div>
      <div className="assistant-cards">
        <section className="assistant-card" aria-labelledby="claude-card">
          <h2 id="claude-card">Claude</h2>
          <ol className="steps">
            <li>
              Open{' '}
              <a
                href="https://claude.ai/customize/connectors"
                target="_blank"
                rel="noreferrer noopener"
              >
                your connectors
              </a>
              .
            </li>
            <li>
              <em>Add custom connector</em>, paste the address.
            </li>
            <li>
              <em>Connect</em>, then allow Jobfily.
            </li>
          </ol>
          <p className="small muted">
            Claude Code: <code className="code-inline">{claudeCodeCommand(origin)}</code>
          </p>
        </section>
        <section className="assistant-card" aria-labelledby="chatgpt-card">
          <h2 id="chatgpt-card">ChatGPT</h2>
          <ol className="steps">
            <li>
              Open{' '}
              <a href="https://chatgpt.com/plugins" target="_blank" rel="noreferrer noopener">
                chatgpt.com/plugins
              </a>
              .
            </li>
            <li>
              <em>Add custom MCP server</em> with the address, OAuth sign-in.
            </li>
            <li>Sign in to Jobfily and allow it.</li>
          </ol>
          <p className="small muted">Your plan or workspace decides whether you may add one.</p>
        </section>
      </div>
      <AssistantStatus />
    </div>
  );
}

/**
 * The onboarding after the first sign-in, one question at a time: your field, your CV, where you
 * live, how to reach you, the countries you would work in, the answers forms ask, and connecting
 * your own assistant. Each step saves as you leave it; every step but the field can be skipped, and
 * all of it changed later. The shortlist starts from the developer roles, changed beside the list.
 * A field with no jobs yet opens a dialog that offers an email, to `me`'s address, when it opens.
 */
export function Welcome({ me }: { me: MeResponse }) {
  const endOn401 = useEndOn401();
  const [step, setStep] = useState<Step>(() => stepFrom(window.location.search));
  const [profile, setProfile] = useState<ProfileResponse | null>(null);
  const [saved, setSaved] = useState<SavedFiltersResponse | null>(null);
  const [loadProblem, setLoadProblem] = useState<unknown>(null);
  const [attempt, setAttempt] = useState(0);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<unknown>(null);
  const [note, setNote] = useState<string | null>(null);

  // What each step edits, until it is saved.
  const [field, setField] = useState<Field | null>(null);
  // The field the coming-soon dialog is open for; null when it is closed.
  const [soon, setSoon] = useState<Field | null>(null);
  const fieldContinue = useRef<HTMLButtonElement>(null);
  const [answers, setAnswers] = useState<ProfileAnswers>({});
  const [answersForm, setAnswersForm] = useState<AnswersForm>(answersFormOf({}));
  /** Something was typed since the last save: the page then asks before it is left. */
  const [typed, setTyped] = useState(false);
  useLeaveWarning(typed);
  const editAnswers = (change: (answers: ProfileAnswers) => ProfileAnswers) => {
    setTyped(true);
    setAnswers(change);
  };

  useEffect(() => {
    let live = true;
    Promise.all([getProfile(), getSavedFilters()]).then(
      ([p, s]) => {
        if (!live) return;
        setProfile(p);
        setSaved(s);
        setField(p.field);
        const home = p.answers.home ?? {};
        setAnswers({
          ...p.answers,
          home: { ...home, timeZone: home.timeZone ?? browserTimeZone() },
        });
        setAnswersForm(answersFormOf(p.answers));
        setLoadProblem(null);
      },
      (error: unknown) => {
        if (!live) return;
        endOn401(error);
        setLoadProblem(error);
      },
    );
    return () => {
      live = false;
    };
    // `endOn401` only reads the session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // The browser's back and forward buttons move between steps.
  useEffect(() => {
    const onPop = () => {
      setProblem(null);
      setNote(null);
      setSoon(null);
      setStep(stepFrom(window.location.search));
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function go(to: Step) {
    setProblem(null);
    setNote(null);
    setSoon(null);
    setStep(to);
    navigate(stepPath(to));
  }

  async function run(work: () => Promise<void>) {
    setBusy(true);
    setProblem(null);
    setNote(null);
    try {
      await work();
    } catch (error) {
      endOn401(error);
      setProblem(error);
    } finally {
      setBusy(false);
    }
  }

  const save = async (patch: ProfilePatchInput) => {
    setProfile(await patchProfile(patch));
    setTyped(false);
  };

  /** Saves the patch, then moves on. */
  const saveAndNext = (patch: ProfilePatchInput) =>
    run(async () => {
      await save(patch);
      const next = nextStep(step);
      if (next) go(next);
    });

  const skip = () => {
    setTyped(false);
    const next = nextStep(step);
    if (next) go(next);
  };
  const back = previousStep(step);
  const onBack = back ? () => go(back) : undefined;

  /** A first shortlist starts from the developer roles; the filters beside it change them. */
  const ensureFilters = async () => {
    if (saved) return saved;
    const first = await saveFilters(startingFilters());
    setSaved(first);
    return first;
  };

  /** Done: marks the onboarding finished and shows the shortlist. */
  const finish = () =>
    run(async () => {
      await ensureFilters();
      await save({ onboarded: true });
      navigate(PATHS.shortlist);
    });

  if (loadProblem !== null)
    return <Problem error={loadProblem} onRetry={() => setAttempt((a) => a + 1)} />;
  if (!profile) return <Loading>Loading…</Loading>;

  const frame = { step, busy, problem, note, onBack };

  let body;
  switch (step) {
    case 'field':
      body = (
        <StepFrame
          {...frame}
          title="What do you work in?"
          submitRef={fieldContinue}
          onSubmit={() => {
            if (!field) {
              setNote('Pick one to continue.');
              return;
            }
            void run(async () => {
              // Saved either way: it tells us which fields to add next.
              if (field !== profile.field) await save({ field });
              if (!isSupported(field)) {
                setSoon(field);
                return;
              }
              await ensureFilters();
              go('cv');
            });
          }}
        >
          <FieldTiles
            value={field}
            onPick={(f) => {
              setField(f);
              setNote(null);
            }}
          />
        </StepFrame>
      );
      break;

    case 'cv':
      body = (
        <StepFrame
          {...frame}
          title="Add your CV"
          onSubmit={skip}
          submitLabel={profile.resume ? 'Continue' : 'Continue without one'}
        >
          <ResumeDrop
            resume={profile.resume}
            busy={busy}
            downloadHref={RESUME_DOWNLOAD}
            onFile={(file) => {
              const why = fileProblem(file);
              if (why) {
                setProblem(null);
                setNote(why);
                return;
              }
              void run(async () => {
                const resume = await uploadResume(file);
                setProfile((p) => (p ? { ...p, resume } : p));
              });
            }}
            onRemove={() =>
              void run(async () => {
                await deleteResume();
                setProfile((p) => (p ? { ...p, resume: null } : p));
              })
            }
          />
        </StepFrame>
      );
      break;

    case 'home':
      body = (
        <StepFrame
          {...frame}
          title="Where do you live?"
          onSubmit={() => void saveAndNext({ answers: { home: answers.home ?? {} } })}
          onSkip={skip}
        >
          <HomeFields
            home={answers.home ?? {}}
            set={(home) => editAnswers((a) => ({ ...a, home }))}
          />
        </StepFrame>
      );
      break;

    case 'contact':
      body = (
        <StepFrame
          {...frame}
          title="How can employers reach you?"
          lead="All optional."
          onSubmit={() => void saveAndNext({ answers: { contact: answers.contact ?? {} } })}
          onSkip={skip}
        >
          <ContactFields
            contact={answers.contact ?? {}}
            set={(contact) => editAnswers((a) => ({ ...a, contact }))}
          />
        </StepFrame>
      );
      break;

    case 'countries':
      body = (
        <StepFrame
          {...frame}
          title="Where can you work?"
          lead="Add each country you could work in."
          onSubmit={() =>
            void run(async () => {
              const workCountries = answers.workCountries ?? [];
              const updated = await patchProfile({
                answers: {
                  citizenships: answers.citizenships ?? [],
                  workCountries,
                  work: {
                    ...(profile.answers.work ?? {}),
                    contractorOk: answers.work?.contractorOk,
                  },
                },
              });
              // The shortlist looks in these countries, unless you set countries yourself. Until it
              // does, the earlier ones are kept here, so Continue tries again after a failed save.
              const before = profile.answers.workCountries ?? [];
              const filters = saved && filtersForCountries(saved, before, workCountries);
              if (filters) {
                setProfile({ ...updated, answers: { ...updated.answers, workCountries: before } });
                setSaved(await saveFilters(filters));
              }
              setProfile(updated);
              setTyped(false);
              go('answers');
            })
          }
          onSkip={skip}
        >
          <CountriesFields
            citizenships={answers.citizenships ?? []}
            workCountries={answers.workCountries ?? []}
            contractorOk={answers.work?.contractorOk}
            setCitizenships={(citizenships) => editAnswers((a) => ({ ...a, citizenships }))}
            setWorkCountries={(workCountries) => editAnswers((a) => ({ ...a, workCountries }))}
            setContractorOk={(contractorOk) =>
              editAnswers((a) => ({ ...a, work: { ...(a.work ?? {}), contractorOk } }))
            }
          />
        </StepFrame>
      );
      break;

    case 'answers':
      body = (
        <StepFrame
          {...frame}
          title="A few quick answers"
          lead="Answer what you know. Skip the rest."
          onSubmit={() => {
            const f = answersForm;
            const ask = wholeNumber(f.payText.ask);
            const floor = wholeNumber(f.payText.floor);
            const current = wholeNumber(f.payText.current);
            if (ask === undefined || floor === undefined || current === undefined) {
              setNote('Pay is a whole number, like 70000 or 70,000.');
              return;
            }
            void saveAndNext({
              answers: {
                // The countries step keeps the contractor answer in the same group.
                work: { ...f.work, contractorOk: profile.answers.work?.contractorOk ?? null },
                background: f.background,
                pay: {
                  ...f.pay,
                  ask,
                  floor,
                  current,
                },
                voluntary: f.voluntary,
                notes: f.notes ?? null,
              },
            });
          }}
          onSkip={skip}
        >
          <AnswersFields
            form={answersForm}
            set={(patch) => {
              setTyped(true);
              setAnswersForm((f) => ({ ...f, ...patch }));
            }}
          />
        </StepFrame>
      );
      break;

    case 'assistant':
      body = (
        <StepFrame
          {...frame}
          title="Connect your assistant"
          lead="In your own chat, Claude or ChatGPT can search your shortlist, keep your tracker, fill in your work history from your CV and draft answers for a job’s form."
          onSubmit={() => void finish()}
          submitLabel="See my shortlist"
          extraActions={
            <button type="button" className="quiet" disabled={busy} onClick={() => void finish()}>
              I&rsquo;ll do this later
            </button>
          }
        >
          <AssistantStep />
        </StepFrame>
      );
      break;
  }

  return (
    <section aria-label="Welcome" className="welcome">
      <StepTrail step={step} />
      {body}
      {step === 'field' && (
        <FieldSoon
          field={soon}
          email={me.email}
          profile={profile}
          onSaved={setProfile}
          onClose={() => setSoon(null)}
          returnFocus={fieldContinue}
        />
      )}
    </section>
  );
}
