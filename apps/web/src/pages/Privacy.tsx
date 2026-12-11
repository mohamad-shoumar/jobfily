import { Link } from '../navigation';
import { PATHS } from '../routes';
import { HOSTING, MAIL_PROVIDER, PRIVACY_CONTACT } from '../site';

/**
 * What Jobfily keeps about a signed-in user, why and for how long. Every line here is what the code
 * and the schema do (docs/data-model.md, ADR 009, ADR 014); change both together.
 */
export function Privacy() {
  return (
    <article className="prose stack">
      <header className="page-head">
        <h1>Privacy</h1>
        <p className="lead">
          What Jobfily keeps about you, why, for how long, and how to delete it. Jobfily keeps only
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
          made from public job postings and holds no one&rsquo;s personal data. Jobfily sets no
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
            Jobfily account. Google tells us your verified email address; we ask for nothing else.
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
            Each job you save: the stage you put it in, when you saved and applied to it, and the
            answers and form questions kept for that job. Kept until you remove the job from your{' '}
            <Link to={PATHS.tracker}>tracker</Link>, hide it while it is only saved, or delete your
            account.
          </dd>

          <dt>Your field and answers</dt>
          <dd>
            What you fill in after signing in: the field you work in, where you live (street address
            if you give one, city, region, country, postal code, time zone), your name, phone and
            links, your citizenships, the countries you would work in with your work-permit answers,
            your work, background and pay answers, and your notes. Every answer is optional, and you
            see and can change each one before it is saved. Kept until you change it or delete your
            account. The city you type is looked up in a list of places on Jobfily&rsquo;s own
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
            jobs. Kept until you change them or delete your account.
          </dd>

          <dt>Your CV</dt>
          <dd>
            The PDF you add, as you sent it, with its file name, size and when you added it. Jobfily
            reads its text only when an assistant you connected asks for it, on Jobfily&rsquo;s own
            server, gives the text to that assistant and does not keep it. Removing the PDF on the
            welcome steps deletes it at once; deleting your account deletes it too.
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
            For each assistant you allow (Claude, ChatGPT or another MCP client): which app it is,
            what you allowed it to do, when you connected it and, if you did, when you disconnected
            it. Its sign-in codes and tokens are kept only as hashes; a code lasts a minute, an
            access token an hour and a refresh token 30 days. A disconnected assistant&rsquo;s
            record is kept until you delete your account; its old tokens no longer work.
          </dd>
          <dd>
            When you ask it something, it can read your shortlist, filters and tracker, the
            questions of a job&rsquo;s form with the answers kept for that job, your work history
            and the text of your CV, with the name and contact details in it. It can change your
            filters, hide jobs, save and move jobs on your tracker, save answers for a job and
            replace your work history. What it reads goes to the company that runs it (Anthropic for
            Claude, OpenAI for ChatGPT), under that company&rsquo;s terms. An assistant never gets
            your voluntary answers, your other answers from the welcome steps, or the answers you
            saved for every job.
          </dd>

          <dt>Server logs</dt>
          <dd>
            Each time an assistant uses one of Jobfily&rsquo;s tools, the server logs your account
            id, the app, the tool, how long it took and whether it worked; never what it asked or
            what it got back. Logs are kept in five files of 10 MB for each part of the server, so
            old lines are overwritten as new ones come in.
          </dd>
        </dl>
      </section>

      <section className="stack">
        <h2>In your browser</h2>
        <p>
          The session cookie (it cannot be read by scripts on the page) and, while you sign in, the
          page to come back to afterwards, kept in your browser for 15 minutes at most.
        </p>
      </section>

      <section className="stack">
        <h2>What we never do</h2>
        <p>
          Your data is never sold and never used for ads. Jobfily does not ask for or keep your AI
          provider&rsquo;s API keys, and it never submits a job application for you.
        </p>
      </section>

      <section className="stack">
        <h2>Deleting your account</h2>
        <p>
          On your <Link to={PATHS.account}>account page</Link>, <strong>Delete account</strong>{' '}
          deletes your account and everything listed above that is tied to it, at once: your email
          address, how you sign in, your sessions, saved filters, hidden jobs, your answers, work
          history, saved answers and CV, connected assistants and their tokens, your unused sign-in
          links and the limit counts for your email address. The database host keeps a short history
          for restoring after a failure; the last copies leave it when that window ends (one day is
          the setting Jobfily plans for). Log lines are not deleted; they are overwritten as
          described above.
        </p>
        <p>
          <strong>Log out everywhere</strong> on the same page ends every session and disconnects
          every assistant without deleting the account.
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
