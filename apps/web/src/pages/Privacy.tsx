import { Link } from '../navigation';
import { PATHS } from '../routes';
import { HOSTING, MAIL_PROVIDER, PRIVACY_CONTACT } from '../site';

/**
 * What Joblify keeps about a signed-in user, why and for how long. Every line here is what the code
 * and the schema do (docs/data-model.md, ADR 009, ADR 014, ADR 018); change both together.
 */
export function Privacy() {
  return (
    <article className="prose stack">
      <header className="page-head">
        <h1>Privacy</h1>
        <p className="lead">
          What Joblify keeps about you, why, for how long, and how to delete it. Joblify keeps only
          what it needs to sign you in, remember your shortlist and fill in application forms.
        </p>
      </header>

      <p role="note" aria-label="Hosting" className="notice">
        Hosting provider and region: {HOSTING ?? 'to be filled in at deploy.'} Sign-in emails are
        sent by: {MAIL_PROVIDER ?? 'to be filled in at deploy.'}
      </p>

      <section className="stack">
        <h2>Without an account</h2>
        <p>
          The public shortlist needs no account and stores nothing about you. The job catalog is
          made from public job postings and holds no one&rsquo;s personal data. Joblify sets no
          cookie until you start to sign in, runs no analytics and loads nothing from other sites.
        </p>
      </section>

      <section className="stack">
        <h2>What is stored when you sign in</h2>
        <dl className="facts">
          <dt>Your email address</dt>
          <dd>
            Your account is one email address (in lower case), with the day it was created. It is
            how you sign in and how we write to you about sign-in. Kept until you delete your
            account.
          </dd>

          <dt>Your Google account id, if you sign in with Google</dt>
          <dd>
            Google&rsquo;s id for your account, so the same Google account always reaches the same
            Joblify account. Google tells us your verified email address; we ask for nothing else.
            Kept until you delete your account.
          </dd>

          <dt>Sign-in links</dt>
          <dd>
            When you ask for an email link we keep your email address and a hash of the link, never
            the link itself. A link works once, for 15 minutes; old ones are deleted as new ones are
            sent, and all of them when you delete your account.
          </dd>

          <dt>Limits on sign-in links</dt>
          <dd>
            To stop abuse we count requests for links in 15-minute windows, keyed by a hash of your
            email address and a hash of your IP address, never the values themselves. Counts older
            than a day are deleted.
          </dd>

          <dt>Sessions</dt>
          <dd>
            A cookie keeps you signed in. We keep only a hash of it, with when the session started,
            when it was last used (at most once an hour) and when it ends: after 14 days unused, and
            30 days after you signed in at the latest. Logging out ends it at once. Ended sessions
            are deleted the next time you sign in, and all of them when you delete your account.
          </dd>

          <dt>Saved filters</dt>
          <dd>
            The roles, levels, countries, arrangements, skills and date window you chose, so your
            shortlist opens with them. Kept until you change them or delete your account.
          </dd>

          <dt>Hidden jobs</dt>
          <dd>
            Each job you mark &ldquo;not for me&rdquo;, and when. Kept so the job does not come
            back, until you show it again on the page <Link to={PATHS.hidden}>Jobs you hid</Link>{' '}
            (from your account) or delete your account.
          </dd>

          <dt>Your tracker</dt>
          <dd>
            Each job you save or use Autofill on: its stage, when you saved it and applied, why it
            was closed, and the answers kept for that job. A job that stays in Applied for 30 days
            with no change is taken as &ldquo;no reply&rdquo;: Joblify moves it to Closed, deletes
            nothing, and you can move it back. A saved job you mark &ldquo;not for me&rdquo; leaves
            the tracker and comes back when you show it again. Kept until you remove the job from
            your <Link to={PATHS.tracker}>tracker</Link> or take back its Save, or delete your
            account.
          </dd>

          <dt>Autofill runs</dt>
          <dd>
            For each job on your tracker, the last time Autofill filled its form: when, how it went,
            how many questions were filled, which were left for you, and the questions the form asks
            with the choices it offers, so an assistant you connected can help with them. What was
            written in the form is not kept. Deleted with the job&rsquo;s place on your tracker.
          </dd>

          <dt>Your field and answers</dt>
          <dd>
            What you fill in after signing in: the field you work in, where you live (street address
            if you give one, city, region, country, postal code, time zone), your name, phone and
            links, your citizenships, the countries you would work in with your work-permit answers,
            your work, background and pay answers, and your notes. Every answer is optional, and you
            see and can change each one before it is saved. Kept until you change it or delete your
            account. The city you type is looked up in a list of places on Joblify&rsquo;s own
            server (from GeoNames) to offer matches; that search is not kept. If you ask to be
            emailed when your field opens, the field you picked is kept with your email address so
            we can tell you once when that field opens; you can stop it on your{' '}
            <Link to={PATHS.account}>account page</Link>.
          </dd>

          <dt>Voluntary answers</dt>
          <dd>
            Only if you give them: gender, pronouns, sexual orientation, ethnicity, disability,
            veteran status, date of birth and the other questions under &ldquo;About you&rdquo;.
            Each has &ldquo;Prefer not to say&rdquo;. They are never used to pick or order your
            jobs; Autofill puts one into a form only where the form asks for it. Kept until you
            change them or delete your account.
          </dd>

          <dt>Your CV</dt>
          <dd>
            The PDF you add, as you sent it, with its file name, size and when you added it.
            Autofill attaches it to the forms you fill. Joblify reads its text only when an
            assistant you connected asks for it, on Joblify&rsquo;s own server, gives the text to
            that assistant and does not keep it. Removing the PDF on the welcome steps deletes it at
            once; deleting your account deletes it too.
          </dd>

          <dt>Your work history</dt>
          <dd>
            The jobs and schools you or your assistant put on{' '}
            <Link to={PATHS.profile}>your profile</Link>: employer, title, place, dates and what you
            did; school, degree, subject and dates. Kept for filling in application forms, until you
            remove them or delete your account.
          </dd>

          <dt>Saved answers</dt>
          <dd>
            The answers to form questions you agreed to keep: the question, your answer and when you
            saved it. An answer for every job is on <Link to={PATHS.profile}>your profile</Link>,
            where you can change or delete it. An answer about one company is kept with that job
            only and goes when you remove the job from your tracker. All of them are deleted with
            your account.
          </dd>

          <dt>Connected assistants</dt>
          <dd>
            For each assistant you allow (Claude, ChatGPT or another MCP client), and for the
            browser extension: which app it is, what you allowed it to do, when you connected it
            and, if you did, when you disconnected it. Its sign-in codes and tokens are kept only as
            hashes; a code lasts a minute, an access token an hour and a refresh token 30 days. Once
            disconnected, its tokens no longer work, and its record is deleted after 30 days.
          </dd>
          <dd>
            When you ask an assistant something, it can read your shortlist, filters and tracker,
            the questions of a job&rsquo;s form with the answers kept for that job, your work
            history and the text of your CV, with the name and contact details in it. It can change
            your filters, hide jobs, save and move jobs on your tracker, save answers for a job and
            replace your work history. What it reads goes to the company that runs it (Anthropic for
            Claude, OpenAI for ChatGPT), under that company&rsquo;s terms. An assistant never gets
            your voluntary answers, your other answers from the welcome steps, or the answers you
            saved for every job.
          </dd>

          <dt>Server logs</dt>
          <dd>
            Each time an assistant uses one of Joblify&rsquo;s tools, the server logs your account
            id, the app, the tool, how long it took and whether it worked; never what it asked or
            what it got back. Each time Autofill reports on a form, it logs your account id, the
            job, how the fill went and how many questions were filled; never a question or an
            answer. Logs are kept in five files of 10 MB for each part of the server, so old lines
            are overwritten as new ones come in.
          </dd>
        </dl>
      </section>

      <section className="stack" aria-labelledby="extension">
        <h2 id="extension">The browser extension</h2>
        <p>
          Autofill needs the Joblify extension, which you install and connect yourself. It starts
          only when you click Autofill on a job, and works only in the tabs it opens itself, on that
          job&rsquo;s form: another page you open there gets nothing. It never submits an
          application, goes on to a form&rsquo;s next page, ticks a consent box, signs, or passes a
          &ldquo;are you human&rdquo; check: those are yours.
        </p>
        <dl className="facts">
          <dt>What it reads</dt>
          <dd>
            The application form in that tab: its questions, the choices they offer, and what each
            field holds, so it does not write over it. From Joblify: your answers (the voluntary
            ones too), work history, saved answers and CV, for the job you clicked.
          </dd>

          <dt>What the job site gets</dt>
          <dd>
            What it writes in the form, and your CV. Some sites keep answers while the form is being
            filled, and most take the CV as soon as it is attached: they have these before you press
            Submit, as they would if you typed them yourself. On a form with more pages, pressing
            Next may send the page before it. That site&rsquo;s own privacy notice applies.
          </dd>

          <dt>What Joblify gets</dt>
          <dd>
            How the fill goes, how many questions were filled, which are left, and the form&rsquo;s
            questions; never what is written in the form. Two things come after that, and only from
            you: the answers you type yourself, and that you applied, when you press Submit and the
            site says thank you, or when you say so. Joblify saves an answer you typed as you leave
            its field, and says so with an Undo button for a few seconds. It is kept for that job,
            and for every job only when the question is the same everywhere and the answer does not
            name the company. If it gives your notice period or the pay you ask for and that part of
            your profile is empty, it fills it in; it never changes one you filled. It never saves a
            voluntary answer (gender, pronouns, sexual orientation, race or ethnicity, disability or
            health, veteran status), a criminal record, your age or date of birth, a consent, a
            password, a code or an identity number. You can see, move, change and delete every saved
            answer on your profile page.
          </dd>

          <dt>What it keeps in your browser</dt>
          <dd>
            The tokens of its connection to your account, until you disconnect it. For each form, in
            memory only: the job&rsquo;s title and company, how the fill went, the form&rsquo;s
            questions, and an answer you typed as you left the page, until it is saved. These go
            when you disconnect it, and when you close Chrome at the latest. Your profile and CV are
            not stored.
          </dd>

          <dt>What it may do in Chrome, and why</dt>
          <dd>
            <ul>
              <li>
                Sites: Joblify, and application forms on Greenhouse, Lever, Ashby and Workable.
              </li>
              <li>
                All other job sites: off, until you allow them in the extension&rsquo;s options.
                Chrome then lets it read every https site; it still works only in the tabs it opens.
                You can take this back on the same page.
              </li>
              <li>
                <code className="code-inline">storage</code>: what it keeps in your browser, above.
              </li>
              <li>
                <code className="code-inline">scripting</code>: to fill the form in the tab it
                opened.
              </li>
              <li>
                <code className="code-inline">notifications</code>: to tell you a form is ready or
                needs you.
              </li>
              <li>
                <code className="code-inline">alarms</code>: to end a fill that hangs, and to ask
                whether your application went through.
              </li>
            </ul>
          </dd>

          <dt>How to disconnect and remove it</dt>
          <dd>
            Click <strong>Disconnect</strong> next to it on your{' '}
            <Link to={PATHS.account}>account page</Link> or in the extension&rsquo;s options, then
            remove it on Chrome&rsquo;s extensions page, which deletes what it keeps in your
            browser. Removing it from your browser does not disconnect it: without Disconnect, the
            connection ends by itself after 30 days unused.
          </dd>
        </dl>
      </section>

      <section className="stack">
        <h2>In your browser</h2>
        <p>
          The session cookie (it cannot be read by scripts on the page) and, while you sign in, the
          page to come back to afterwards, kept in your browser for 15 minutes at most. What the
          extension keeps is above.
        </p>
      </section>

      <section className="stack">
        <h2>What we never do</h2>
        <p>
          Your data is never sold and never used for ads. Joblify does not ask for or keep your AI
          provider&rsquo;s API keys, and it never submits a job application for you.
        </p>
      </section>

      <section className="stack">
        <h2>Deleting your account</h2>
        <p>
          On your <Link to={PATHS.account}>account page</Link>, <strong>Delete account</strong>{' '}
          deletes your account and everything listed above that is tied to it, at once: your email
          address, how you sign in, your sessions, saved filters, hidden jobs, tracker, Autofill
          runs, your answers, work history, saved answers and CV, the connected assistants and
          extension with their tokens, your unused sign-in links and the limit counts for your email
          address. The database host keeps a short history for restoring after a failure; the last
          copies leave it when that window ends (one day is the setting Joblify plans for). Log
          lines are not deleted; they are overwritten as described above.
        </p>
        <p>
          <strong>Log out everywhere</strong> on the same page ends every session and disconnects
          every assistant and the extension, without deleting the account.
        </p>
      </section>

      <section className="stack">
        <h2>Questions</h2>
        <p>
          Write to <a href={`mailto:${PRIVACY_CONTACT}`}>{PRIVACY_CONTACT}</a>.
        </p>
      </section>
    </article>
  );
}
