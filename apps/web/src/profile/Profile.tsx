import { Link } from '../navigation';
import { CopyButton } from '../pages/McpSteps';
import { PATHS } from '../routes';
import { SavedAnswers } from './SavedAnswers';
import { WorkHistoryEditor } from './WorkHistoryEditor';

const ASK =
  'Read my CV on Joblify and fill in my work history and education. Show me what you will save first.';

/** Your profile: the jobs, schools and answers application forms ask for again and again. */
export function Profile() {
  return (
    <div className="stack narrow">
      <header className="page-head">
        <h1>Your profile</h1>
        <p className="muted">
          What application forms ask again and again. Your name, contact lines, work permits and
          other answers are in <Link to={`${PATHS.welcome}?step=field`}>your answers</Link>.
        </p>
      </header>

      <section className="card stack" aria-labelledby="work-history">
        <h2 id="work-history">Work history</h2>
        <div className="ask-assistant">
          <p>
            Your own Claude or ChatGPT can fill this in. Once it is{' '}
            <Link to={PATHS.account}>connected to Joblify</Link>, ask it:
          </p>
          <div className="copy-row">
            <q>{ASK}</q>
            <CopyButton text={ASK} label="Copy" />
          </div>
          <p className="hint">Then check what it wrote here, and change what is wrong.</p>
        </div>
        <WorkHistoryEditor />
      </section>

      <section className="card stack" aria-labelledby="saved-answers">
        <h2 id="saved-answers">Saved answers</h2>
        <p className="muted">
          What you typed into application forms. An answer that fits every job is filled into every
          form; the rest are kept with their job only.
        </p>
        <SavedAnswers />
      </section>
    </div>
  );
}
