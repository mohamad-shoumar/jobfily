import type {
  Field,
  ProfileAnswers,
  ProfilePatchInput,
  ProfileResponse,
  SavedFiltersResponse,
} from '@jobfily/shared';
import { useCallback, useEffect, useState } from 'react';
import { getConnections } from '../identity/api';
import { getSavedFilters, saveFilters } from '../me/api';
import { navigate } from '../navigation';
import { claudeCodeCommand, mcpUrl } from '../pages/mcp-url';
import { CopyButton } from '../pages/McpSteps';
import { PATHS } from '../routes';
import { useEndOn401 } from '../session';
import { Loading, Problem } from '../ui/states';
import { deleteResume, getProfile, patchProfile, RESUME_DOWNLOAD, uploadResume } from './api';
import { browserTimeZone } from './countries';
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
  RolesFields,
} from './Steps';
import {
  filtersFrom,
  nextStep,
  previousStep,
  type RolesForm,
  rolesFormFrom,
  type Step,
  stepFrom,
  wholeNumber,
  withWorkCountries,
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
          const live = connections.filter((c) => !c.expired);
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
 * The onboarding after the first sign-in, one question at a time: your field, your CV, the roles
 * you want (your shortlist's filters), where you live, how to reach you, the countries you would
 * work in, the answers forms ask, and connecting your own assistant. Each step saves as you leave
 * it; every step but the field and the roles can be skipped, and all of it changed later.
 */
export function Welcome() {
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
  const [roles, setRoles] = useState<RolesForm>(rolesFormFrom(null, null));
  const [answers, setAnswers] = useState<ProfileAnswers>({});
  const [answersForm, setAnswersForm] = useState<AnswersForm>(answersFormOf({}));

  useEffect(() => {
    let live = true;
    Promise.all([getProfile(), getSavedFilters()]).then(
      ([p, s]) => {
        if (!live) return;
        setProfile(p);
        setSaved(s);
        setField(p.field);
        setRoles(rolesFormFrom(s, p.field));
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
    const onPop = () => setStep(stepFrom(window.location.search));
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  function go(to: Step) {
    setProblem(null);
    setNote(null);
    setStep(to);
    window.history.pushState(null, '', stepPath(to));
    window.scrollTo(0, 0);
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

  const save = async (patch: ProfilePatchInput) => setProfile(await patchProfile(patch));

  /** Saves the patch, then moves on. */
  const saveAndNext = (patch: ProfilePatchInput) =>
    run(async () => {
      await save(patch);
      const next = nextStep(step);
      if (next) go(next);
    });

  const skip = () => {
    const next = nextStep(step);
    if (next) go(next);
  };
  const back = previousStep(step);
  const onBack = back ? () => go(back) : undefined;

  /** Done: marks the onboarding finished and shows the shortlist. It needs saved filters. */
  const finish = () =>
    run(async () => {
      if (!saved) {
        go('roles');
        setNote('Pick the roles you want first: your shortlist is built from them.');
        return;
      }
      await save({ onboarded: true });
      navigate(PATHS.shortlist);
    });

  if (loadProblem !== null)
    return <Problem error={loadProblem} onRetry={() => setAttempt((a) => a + 1)} />;
  if (!profile) return <Loading>Loading…</Loading>;

  const frame = { step, busy, problem, onBack };

  let body;
  switch (step) {
    case 'field':
      body = (
        <StepFrame
          {...frame}
          title="Which field do you work in?"
          lead="Pick one. It ticks the right roles for you next; you can change them."
          why={
            <>
              <h2 className="label">Why we ask</h2>
              <p>
                Your field decides which roles Jobfily looks for. Something else? Jobfily lists
                software jobs only, for now.
              </p>
            </>
          }
          onSubmit={profile.field ? skip : undefined}
        >
          <FieldTiles
            value={field}
            busy={busy}
            onPick={(f) => {
              setField(f);
              if (!saved) setRoles(rolesFormFrom(null, f));
              void saveAndNext({ field: f });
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
          lead="Keep it here, ready for the forms that ask for it."
          why={
            <>
              <h2 className="label">What happens to it</h2>
              <p>
                It is stored as you send it, only for you, and deleted with your account. Jobfily
                does not read it or send it anywhere.
              </p>
            </>
          }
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

    case 'roles':
      body = (
        <StepFrame
          {...frame}
          title="What are you looking for?"
          lead="Your shortlist is built from these. Change them any time from the list."
          why={
            <>
              <h2 className="label">How it works</h2>
              <p>
                Jobs are matched on what the posting says. A job that does not say its level or
                arrangement is kept, never dropped.
              </p>
            </>
          }
          onSubmit={() => {
            if (roles.roles.length === 0) {
              setNote('Pick at least one role.');
              return;
            }
            void run(async () => {
              setSaved(await saveFilters(filtersFrom(roles, saved)));
              go('home');
            });
          }}
          onSkip={saved ? skip : undefined}
        >
          <RolesFields form={roles} set={(patch) => setRoles((r) => ({ ...r, ...patch }))} />
        </StepFrame>
      );
      break;

    case 'home':
      body = (
        <StepFrame
          {...frame}
          title="Where do you live?"
          lead="Forms ask for your city and country. No street address needed."
          why={
            <>
              <h2 className="label">Why we ask</h2>
              <p>
                Most forms ask where you are based, and remote jobs often ask your time zone. We
                filled in the one your browser uses.
              </p>
            </>
          }
          onSubmit={() => void saveAndNext({ answers: { home: answers.home ?? {} } })}
          onSkip={skip}
        >
          <HomeFields
            home={answers.home ?? {}}
            set={(home) => setAnswers((a) => ({ ...a, home }))}
          />
        </StepFrame>
      );
      break;

    case 'contact':
      body = (
        <StepFrame
          {...frame}
          title="How can employers reach you?"
          lead="The contact lines every form starts with."
          why={
            <>
              <h2 className="label">Who sees this</h2>
              <p>Only you, and the forms you choose to fill in with it.</p>
            </>
          }
          onSubmit={() => void saveAndNext({ answers: { contact: answers.contact ?? {} } })}
          onSkip={skip}
        >
          <ContactFields
            contact={answers.contact ?? {}}
            set={(contact) => setAnswers((a) => ({ ...a, contact }))}
          />
        </StepFrame>
      );
      break;

    case 'countries':
      body = (
        <StepFrame
          {...frame}
          title="Where can you work?"
          lead="The questions about work permits, answered once per country."
          why={
            <>
              <h2 className="label">Why we ask</h2>
              <p>
                Nearly every form asks whether you may work there and whether you need a visa. A
                wrong answer can end an application, so check each one: only a citizenship you list
                fills in its own country.
              </p>
            </>
          }
          onSubmit={() =>
            void run(async () => {
              const workCountries = answers.workCountries ?? [];
              await save({
                answers: {
                  citizenships: answers.citizenships ?? [],
                  workCountries,
                  work: {
                    ...(profile.answers.work ?? {}),
                    contractorOk: answers.work?.contractorOk,
                  },
                },
              });
              // The shortlist looks in these countries, unless you set countries yourself.
              if (saved && saved.countries.length === 0 && workCountries.length > 0)
                setSaved(await saveFilters(withWorkCountries(saved, workCountries)));
              go('answers');
            })
          }
          onSkip={skip}
        >
          <CountriesFields
            citizenships={answers.citizenships ?? []}
            workCountries={answers.workCountries ?? []}
            contractorOk={answers.work?.contractorOk}
            setCitizenships={(citizenships) => setAnswers((a) => ({ ...a, citizenships }))}
            setWorkCountries={(workCountries) => setAnswers((a) => ({ ...a, workCountries }))}
            setContractorOk={(contractorOk) =>
              setAnswers((a) => ({ ...a, work: { ...(a.work ?? {}), contractorOk } }))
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
          lead="The questions forms ask again and again. Answer what you like; skip the rest."
          why={
            <>
              <h2 className="label">Why we ask</h2>
              <p>
                Answered once here, ready for every form. A blank answer is never filled in for you.
              </p>
            </>
          }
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
            set={(patch) => setAnswersForm((f) => ({ ...f, ...patch }))}
          />
        </StepFrame>
      );
      break;

    case 'assistant':
      body = (
        <StepFrame
          {...frame}
          title="Connect your assistant"
          lead="Ask Claude or ChatGPT about your shortlist, in your own chat, on the plan you already pay for."
          why={
            <>
              <h2 className="label">What it can do</h2>
              <p>
                Search your shortlist, read a posting, change your filters and set jobs aside. No
                API keys. Disconnect it any time from your account.
              </p>
            </>
          }
          onSubmit={() => void finish()}
          submitLabel="See my shortlist"
          extraActions={
            <button type="button" className="quiet" onClick={() => void finish()}>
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
      {note && (
        <p role="alert" className="notice notice-warning">
          {note}
        </p>
      )}
      {body}
    </section>
  );
}
