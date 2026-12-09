import {
  type ETHNICITIES,
  FIELDS,
  type Field,
  type GENDERS,
  type MARITAL_STATUSES,
  MAX_RESUME_BYTES,
  type NOTICE_PERIODS,
  type ORIENTATIONS,
  type PAY_PERIODS,
  type ProfileAnswers,
  type ResumeInfo,
  SHORTLIST_ARRANGEMENTS,
  SHORTLIST_LEVELS,
  SHORTLIST_ROLES,
  type TRAVEL,
  type YES_NO_PREFER,
} from '@jobfily/shared';
import { type ReactNode, useId, useRef, useState } from 'react';
import { formatDay } from '../shortlist/format';
import { ARRANGEMENT_NAMES, LEVEL_NAMES, ROLE_NAMES } from '../shortlist/form';
import { Choice, YES_NO, ynBool, ynValue } from './Frame';
import { COUNTRIES, countryName, timeZones } from './countries';
import { FIELD_NAMES, type RolesForm } from './flow';

const toggle = <T,>(list: readonly T[], value: T, on: boolean): T[] =>
  on ? [...list, value] : list.filter((v) => v !== value);

/** A labelled text box. Empty means "not answered". */
export function TextField({
  label,
  value,
  onChange,
  hint,
  type = 'text',
  autoComplete,
  inputMode,
  placeholder,
}: {
  label: string;
  value: string | null | undefined;
  onChange: (value: string) => void;
  hint?: string;
  type?: string;
  autoComplete?: string;
  inputMode?: 'text' | 'tel' | 'url' | 'numeric' | 'email';
  placeholder?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <input
        id={id}
        type={type}
        value={value ?? ''}
        autoComplete={autoComplete}
        inputMode={inputMode}
        placeholder={placeholder}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      {hint && (
        <p id={`${id}-hint`} className="hint">
          {hint}
        </p>
      )}
    </div>
  );
}

/** A labelled drop-down; the first option is "not answered". */
export function SelectField<T extends string>({
  label,
  value,
  options,
  onChange,
  empty = 'Choose…',
  autoComplete,
}: {
  label: string;
  value: T | null | undefined;
  options: readonly { value: T; label: string }[];
  onChange: (value: T | null) => void;
  empty?: string;
  autoComplete?: string;
}) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <select
        id={id}
        value={value ?? ''}
        autoComplete={autoComplete}
        onChange={(e) => onChange(e.target.value === '' ? null : (e.target.value as T))}
      >
        <option value="">{empty}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

const COUNTRY_OPTIONS = COUNTRIES.map((c) => ({ value: c.code, label: c.name }));

/* ------------------------------------------------------------------------------------------------ */
/* 1. Field                                                                                         */
/* ------------------------------------------------------------------------------------------------ */

/** Eight tiles; picking one is the whole step. The one saved before is marked. */
export function FieldTiles({
  value,
  busy,
  onPick,
}: {
  value: Field | null;
  busy: boolean;
  onPick: (field: Field) => void;
}) {
  return (
    <ul className="tiles" aria-label="Fields">
      {FIELDS.map((f) => (
        <li key={f}>
          <button
            type="button"
            className="tile"
            aria-pressed={value === f}
            disabled={busy}
            onClick={() => onPick(f)}
          >
            <span className="tile-name">{FIELD_NAMES[f].name}</span>
            <span className="tile-hint">{FIELD_NAMES[f].hint}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

/* ------------------------------------------------------------------------------------------------ */
/* 2. CV                                                                                            */
/* ------------------------------------------------------------------------------------------------ */

const sizeLine = (bytes: number) =>
  bytes < 1024 * 1024
    ? `${Math.max(1, Math.round(bytes / 1024))} KB`
    : `${(bytes / 1048576).toFixed(1)} MB`;

/** Why a chosen file cannot be sent, before sending it; null when it can. */
export function fileProblem(file: File): string | null {
  const pdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  if (!pdf) return 'Only PDF files, please.';
  if (file.size > MAX_RESUME_BYTES) return 'That file is over 5 MB. Please send a smaller PDF.';
  if (file.size === 0) return 'That file is empty.';
  return null;
}

/**
 * The CV: drop a PDF on the box or choose one. Once saved, its name and size, with Replace and
 * Remove and a link to download it.
 */
export function ResumeDrop({
  resume,
  busy,
  onFile,
  onRemove,
  downloadHref,
}: {
  resume: ResumeInfo | null;
  busy: boolean;
  onFile: (file: File) => void;
  onRemove: () => void;
  downloadHref: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const id = useId();

  const picker = (
    <input
      ref={input}
      id={id}
      type="file"
      accept="application/pdf,.pdf"
      className="visually-hidden"
      onChange={(e) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (file) onFile(file);
      }}
    />
  );

  if (resume)
    return (
      <div className="resume-saved" aria-busy={busy}>
        {picker}
        <span className="resume-icon" aria-hidden="true">
          PDF
        </span>
        <span className="resume-name break">
          <a href={downloadHref} download>
            {resume.fileName}
          </a>
          <span className="muted small">
            {' '}
            · {sizeLine(resume.sizeBytes)} · added {formatDay(resume.uploadedAt)}
          </span>
        </span>
        <button
          type="button"
          className="quiet"
          disabled={busy}
          onClick={() => input.current?.click()}
        >
          Replace
        </button>
        <button type="button" className="quiet" disabled={busy} onClick={onRemove}>
          Remove
        </button>
      </div>
    );

  return (
    <div
      className={over ? 'drop-zone over' : 'drop-zone'}
      aria-busy={busy}
      onDragOver={(e) => {
        e.preventDefault();
        setOver(true);
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setOver(false);
        const file = e.dataTransfer.files[0];
        if (file) onFile(file);
      }}
    >
      {picker}
      <p className="drop-title">{busy ? 'Saving your CV…' : 'Drop your CV here'}</p>
      <p className="muted small">PDF, up to 5 MB</p>
      <label htmlFor={id} className="button">
        Choose a file
      </label>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ */
/* 3. Roles                                                                                         */
/* ------------------------------------------------------------------------------------------------ */

function Chips<T extends string>({
  legend,
  hint,
  values,
  names,
  chosen,
  onChange,
}: {
  legend: string;
  hint?: string;
  values: readonly T[];
  names: Record<T, string>;
  chosen: readonly T[];
  onChange: (chosen: T[]) => void;
}) {
  return (
    <fieldset className="question">
      <legend>
        <span className="question-text">{legend}</span>
        {hint && <span className="question-hint">{hint}</span>}
      </legend>
      <div className="chip-picks">
        {values.map((v) => (
          <label key={v}>
            <input
              type="checkbox"
              value={v}
              checked={chosen.includes(v)}
              onChange={(e) => onChange(toggle(chosen, v, e.target.checked))}
            />
            <span>{names[v]}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function RolesFields({
  form,
  set,
}: {
  form: RolesForm;
  set: (patch: Partial<RolesForm>) => void;
}) {
  return (
    <div className="stack-lg">
      <Chips
        legend="Roles"
        hint="Ticked from your field. One at least."
        values={SHORTLIST_ROLES}
        names={ROLE_NAMES}
        chosen={form.roles}
        onChange={(roles) => set({ roles })}
      />
      <Chips
        legend="Level"
        hint="None ticked means every level."
        values={SHORTLIST_LEVELS}
        names={LEVEL_NAMES}
        chosen={form.levels}
        onChange={(levels) => set({ levels })}
      />
      <Chips
        legend="How you want to work"
        hint="None ticked means any."
        values={SHORTLIST_ARRANGEMENTS}
        names={ARRANGEMENT_NAMES}
        chosen={form.arrangements}
        onChange={(arrangements) => set({ arrangements })}
      />
      <TextField
        label="Your skills"
        value={form.skills}
        placeholder="TypeScript, PostgreSQL, React"
        hint="Separated by commas. Jobs that name them come first; they hide nothing."
        onChange={(skills) => set({ skills })}
      />
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ */
/* 4. Home                                                                                          */
/* ------------------------------------------------------------------------------------------------ */

type Home = NonNullable<ProfileAnswers['home']>;

export function HomeFields({ home, set }: { home: Home; set: (home: Home) => void }) {
  // The saved or browser's zone is always a choice, even when the browser's list leaves it out.
  const listed = timeZones();
  const zones =
    listed && home.timeZone && !listed.includes(home.timeZone)
      ? [home.timeZone, ...listed]
      : listed;
  return (
    <div className="form-grid">
      <SelectField
        label="Country"
        value={home.country}
        options={COUNTRY_OPTIONS}
        autoComplete="country"
        onChange={(country) => set({ ...home, country })}
      />
      <TextField
        label="City"
        value={home.city}
        autoComplete="address-level2"
        onChange={(city) => set({ ...home, city })}
      />
      <TextField
        label="State or region"
        value={home.region}
        autoComplete="address-level1"
        onChange={(region) => set({ ...home, region })}
      />
      <TextField
        label="Postal code"
        value={home.postalCode}
        autoComplete="postal-code"
        onChange={(postalCode) => set({ ...home, postalCode })}
      />
      {zones ? (
        <SelectField
          label="Time zone"
          value={home.timeZone}
          options={zones.map((z) => ({ value: z, label: z.replace(/_/g, ' ') }))}
          onChange={(timeZone) => set({ ...home, timeZone })}
        />
      ) : (
        <TextField
          label="Time zone"
          value={home.timeZone}
          placeholder="Europe/Lisbon"
          onChange={(timeZone) => set({ ...home, timeZone: timeZone.trim() || null })}
        />
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ */
/* 5. Contact                                                                                       */
/* ------------------------------------------------------------------------------------------------ */

type Contact = NonNullable<ProfileAnswers['contact']>;

export function ContactFields({
  contact,
  set,
}: {
  contact: Contact;
  set: (contact: Contact) => void;
}) {
  return (
    <div className="form-grid">
      <TextField
        label="Full name"
        value={contact.fullName}
        autoComplete="name"
        onChange={(fullName) => set({ ...contact, fullName })}
      />
      <TextField
        label="Phone"
        type="tel"
        inputMode="tel"
        value={contact.phone}
        autoComplete="tel"
        hint="With the country code."
        onChange={(phone) => set({ ...contact, phone })}
      />
      <TextField
        label="LinkedIn"
        inputMode="url"
        value={contact.linkedin}
        placeholder="linkedin.com/in/your-name"
        onChange={(linkedin) => set({ ...contact, linkedin })}
      />
      <TextField
        label="GitHub"
        inputMode="url"
        value={contact.github}
        placeholder="github.com/your-name"
        onChange={(github) => set({ ...contact, github })}
      />
      <TextField
        label="Website or portfolio"
        inputMode="url"
        value={contact.website}
        autoComplete="url"
        onChange={(website) => set({ ...contact, website })}
      />
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ */
/* 6. Countries                                                                                     */
/* ------------------------------------------------------------------------------------------------ */

type WorkCountries = NonNullable<ProfileAnswers['workCountries']>;

/** A drop-down that adds a country to a list, then resets. */
function AddCountry({
  label,
  taken,
  onAdd,
}: {
  label: string;
  taken: readonly string[];
  onAdd: (code: string) => void;
}) {
  const id = useId();
  return (
    <div className="field add-country">
      <label htmlFor={id} className="field-label">
        {label}
      </label>
      <select
        id={id}
        value=""
        onChange={(e) => {
          if (e.target.value) onAdd(e.target.value);
        }}
      >
        <option value="">Add a country…</option>
        {COUNTRIES.filter((c) => !taken.includes(c.code)).map((c) => (
          <option key={c.code} value={c.code}>
            {c.name}
          </option>
        ))}
      </select>
    </div>
  );
}

export function CountriesFields({
  citizenships,
  workCountries,
  contractorOk,
  setCitizenships,
  setWorkCountries,
  setContractorOk,
}: {
  citizenships: readonly string[];
  workCountries: WorkCountries;
  contractorOk: boolean | null | undefined;
  setCitizenships: (codes: string[]) => void;
  setWorkCountries: (rows: WorkCountries) => void;
  setContractorOk: (ok: boolean) => void;
}) {
  const setRow = (code: string, patch: Partial<WorkCountries[number]>) =>
    setWorkCountries(workCountries.map((r) => (r.country === code ? { ...r, ...patch } : r)));
  return (
    <div className="stack-lg">
      <section className="question" aria-labelledby="citizenships">
        <h2 id="citizenships" className="question-text">
          Your citizenships
        </h2>
        {citizenships.length > 0 && (
          <ul className="tag-list">
            {citizenships.map((code) => (
              <li key={code} className="tag">
                {countryName(code)}
                <button
                  type="button"
                  className="tag-remove"
                  aria-label={`Remove ${countryName(code)}`}
                  onClick={() => setCitizenships(citizenships.filter((c) => c !== code))}
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        )}
        {citizenships.length < 10 && (
          <AddCountry
            label="Add a citizenship"
            taken={citizenships}
            onAdd={(code) => setCitizenships([...citizenships, code])}
          />
        )}
      </section>

      <section className="question" aria-labelledby="work-countries">
        <h2 id="work-countries" className="question-text">
          Countries you would work in
        </h2>
        <p className="question-hint">
          Your shortlist shows jobs in these countries, and remote ones. Forms ask the two questions
          for each.
        </p>
        {workCountries.length > 0 && (
          <ul className="country-rows">
            {workCountries.map((row) => {
              const name = countryName(row.country);
              return (
                <li key={row.country} className="country-row">
                  <div className="country-row-head">
                    <strong>{name}</strong>
                    <button
                      type="button"
                      className="quiet"
                      aria-label={`Remove ${name}`}
                      onClick={() =>
                        setWorkCountries(workCountries.filter((r) => r.country !== row.country))
                      }
                    >
                      Remove
                    </button>
                  </div>
                  <Choice
                    legend={`Allowed to work in ${name} now?`}
                    options={YES_NO}
                    value={ynValue(row.authorized)}
                    onChange={(v) => setRow(row.country, { authorized: ynBool(v) })}
                  />
                  <Choice
                    legend={`Need a visa sponsored for ${name}?`}
                    options={YES_NO}
                    value={ynValue(row.needsSponsorship)}
                    onChange={(v) => setRow(row.country, { needsSponsorship: ynBool(v) })}
                  />
                </li>
              );
            })}
          </ul>
        )}
        {workCountries.length < 30 && (
          <AddCountry
            label="Add a country"
            taken={workCountries.map((r) => r.country)}
            onAdd={(code) =>
              setWorkCountries([
                ...workCountries,
                {
                  country: code,
                  // A citizen may work there; nothing else is assumed.
                  authorized: citizenships.includes(code) ? true : null,
                  needsSponsorship: citizenships.includes(code) ? false : null,
                },
              ])
            }
          />
        )}
      </section>

      <label className="choice">
        <input
          type="checkbox"
          checked={contractorOk === true}
          onChange={(e) => setContractorOk(e.target.checked)}
        />
        <span>Working remotely as a contractor, or through an employer of record, is fine</span>
      </label>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------ */
/* 7. Answers                                                                                       */
/* ------------------------------------------------------------------------------------------------ */

const NOTICE_NAMES: Record<(typeof NOTICE_PERIODS)[number], string> = {
  now: 'I can start now',
  one_week: '1 week',
  two_weeks: '2 weeks',
  one_month: '1 month',
  two_months: '2 months',
  three_months_or_more: '3 months or more',
};
const TRAVEL_NAMES: Record<(typeof TRAVEL)[number], string> = {
  none: 'None',
  some: 'Some',
  often: 'Often',
};
const PERIOD_NAMES: Record<(typeof PAY_PERIODS)[number], string> = {
  year: 'a year',
  month: 'a month',
  hour: 'an hour',
};
const YNP_NAMES: Record<(typeof YES_NO_PREFER)[number], string> = {
  yes: 'Yes',
  no: 'No',
  prefer_not: 'Prefer not to say',
};
const GENDER_NAMES: Record<(typeof GENDERS)[number], string> = {
  woman: 'Woman',
  man: 'Man',
  non_binary: 'Non-binary',
  other: 'Another gender',
  prefer_not: 'Prefer not to say',
};
const ORIENTATION_NAMES: Record<(typeof ORIENTATIONS)[number], string> = {
  heterosexual: 'Heterosexual',
  gay_or_lesbian: 'Gay or lesbian',
  bisexual: 'Bisexual',
  other: 'Another orientation',
  prefer_not: 'Prefer not to say',
};
const ETHNICITY_NAMES: Record<(typeof ETHNICITIES)[number], string> = {
  american_indian_or_alaska_native: 'American Indian or Alaska Native',
  east_asian: 'East Asian',
  south_asian: 'South Asian',
  southeast_asian: 'Southeast Asian',
  black_or_african: 'Black or African',
  hispanic_or_latino: 'Hispanic or Latino',
  middle_eastern_or_north_african: 'Middle Eastern or North African',
  native_hawaiian_or_pacific_islander: 'Native Hawaiian or Pacific Islander',
  white: 'White',
  two_or_more: 'Two or more',
  prefer_not: 'Prefer not to say',
};
const MARITAL_NAMES: Record<(typeof MARITAL_STATUSES)[number], string> = {
  single: 'Single',
  married: 'Married',
  civil_partnership: 'Civil partnership',
  divorced: 'Divorced',
  widowed: 'Widowed',
  prefer_not: 'Prefer not to say',
};

const optionsOf = <T extends string>(names: Record<T, string>) =>
  (Object.keys(names) as T[]).map((value) => ({ value, label: names[value] }));

/** What the answers step edits: four groups and the notes. */
export interface AnswersForm {
  work: NonNullable<ProfileAnswers['work']>;
  background: NonNullable<ProfileAnswers['background']>;
  pay: NonNullable<ProfileAnswers['pay']>;
  voluntary: NonNullable<ProfileAnswers['voluntary']>;
  notes: string | null | undefined;
  /** Pay boxes as typed, so "70,000" can be typed; read with wholeNumber on save. */
  payText: { ask: string; floor: string; current: string };
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  const id = useId();
  return (
    <section className="answer-group" aria-labelledby={id}>
      <h2 id={id} className="answer-group-title">
        {title}
      </h2>
      {children}
    </section>
  );
}

export function AnswersFields({
  form,
  set,
}: {
  form: AnswersForm;
  set: (patch: Partial<AnswersForm>) => void;
}) {
  const { work, background, pay, voluntary } = form;
  const w = (patch: Partial<AnswersForm['work']>) => set({ work: { ...work, ...patch } });
  const b = (patch: Partial<AnswersForm['background']>) =>
    set({ background: { ...background, ...patch } });
  const p = (patch: Partial<AnswersForm['pay']>) => set({ pay: { ...pay, ...patch } });
  const v = (patch: Partial<AnswersForm['voluntary']>) =>
    set({ voluntary: { ...voluntary, ...patch } });
  const payText = (patch: Partial<AnswersForm['payText']>) =>
    set({ payText: { ...form.payText, ...patch } });
  const ynp = optionsOf(YNP_NAMES);

  return (
    <div className="stack-lg">
      <Group title="Work">
        <Choice
          legend="Happy to work on-site or hybrid?"
          options={YES_NO}
          value={ynValue(work.onsite)}
          onChange={(x) => w({ onsite: ynBool(x) })}
        />
        <Choice
          legend="Would you relocate for the right job?"
          options={YES_NO}
          value={ynValue(work.relocate)}
          onChange={(x) => w({ relocate: ynBool(x) })}
        />
        <div className="form-grid">
          <SelectField
            label="Notice period"
            value={work.noticePeriod}
            options={optionsOf(NOTICE_NAMES)}
            onChange={(noticePeriod) => w({ noticePeriod })}
          />
        </div>
        <Choice
          legend="How much travel is fine?"
          options={optionsOf(TRAVEL_NAMES)}
          value={work.travel}
          onChange={(travel) => w({ travel })}
        />
      </Group>

      <Group title="Background">
        <Choice
          legend="Do you hold a security clearance?"
          options={YES_NO}
          value={ynValue(background.clearance)}
          onChange={(x) => b({ clearance: ynBool(x) })}
        />
        <Choice
          legend="Will you need adjustments for interviews?"
          options={ynp}
          value={background.adjustments}
          onChange={(adjustments) => b({ adjustments })}
        />
        <Choice
          legend="Are you 18 or over?"
          options={YES_NO}
          value={ynValue(background.over18)}
          onChange={(x) => b({ over18: ynBool(x) })}
        />
      </Group>

      <Group title="Pay">
        <div className="form-grid">
          <TextField
            label="Currency"
            value={pay.currency}
            placeholder="EUR"
            hint="Three letters."
            onChange={(currency) =>
              p({ currency: currency.trim().toUpperCase().slice(0, 3) || null })
            }
          />
          <SelectField
            label="Per"
            value={pay.period}
            options={optionsOf(PERIOD_NAMES)}
            onChange={(period) => p({ period })}
          />
          <TextField
            label="What you ask for"
            inputMode="numeric"
            value={form.payText.ask}
            onChange={(ask) => payText({ ask })}
          />
          <TextField
            label="The lowest you would take"
            inputMode="numeric"
            value={form.payText.floor}
            hint="Only you see this."
            onChange={(floor) => payText({ floor })}
          />
          <TextField
            label="Current pay"
            inputMode="numeric"
            value={form.payText.current}
            hint="Only for forms that ask. Some places do not allow the question."
            onChange={(current) => payText({ current })}
          />
          <TextField
            label="Current benefits"
            value={pay.currentBenefits}
            placeholder="Health cover, pension"
            onChange={(currentBenefits) => p({ currentBenefits })}
          />
        </div>
      </Group>

      <details className="answer-group voluntary">
        <summary>
          <span className="answer-group-title">About you</span>
          <span className="muted small"> · voluntary questions some forms ask</span>
        </summary>
        <p className="hint">
          Every one is optional and has &ldquo;Prefer not to say&rdquo;. A question left blank is
          left for you to answer on the form. They are deleted with your account.
        </p>
        <div className="form-grid">
          <SelectField
            label="Gender"
            value={voluntary.gender}
            options={optionsOf(GENDER_NAMES)}
            onChange={(gender) => v({ gender })}
          />
          <TextField
            label="Pronouns"
            value={voluntary.pronouns}
            onChange={(pronouns) => v({ pronouns })}
          />
          <SelectField
            label="Transgender"
            value={voluntary.transgender}
            options={ynp}
            onChange={(transgender) => v({ transgender })}
          />
          <SelectField
            label="Sexual orientation"
            value={voluntary.orientation}
            options={optionsOf(ORIENTATION_NAMES)}
            onChange={(orientation) => v({ orientation })}
          />
          <SelectField
            label="Ethnicity"
            value={voluntary.ethnicity}
            options={optionsOf(ETHNICITY_NAMES)}
            onChange={(ethnicity) => v({ ethnicity })}
          />
          <SelectField
            label="Hispanic or Latino"
            value={voluntary.hispanicOrLatino}
            options={ynp}
            onChange={(hispanicOrLatino) => v({ hispanicOrLatino })}
          />
          <SelectField
            label="Disability"
            value={voluntary.disability}
            options={ynp}
            onChange={(disability) => v({ disability })}
          />
          <SelectField
            label="Veteran"
            value={voluntary.veteran}
            options={ynp}
            onChange={(veteran) => v({ veteran })}
          />
          <SelectField
            label="Neurodivergent"
            value={voluntary.neurodivergent}
            options={ynp}
            onChange={(neurodivergent) => v({ neurodivergent })}
          />
          <TextField
            label="Date of birth"
            type="date"
            value={voluntary.dateOfBirth}
            onChange={(dateOfBirth) => v({ dateOfBirth: dateOfBirth || null })}
          />
          <SelectField
            label="Marital status"
            value={voluntary.maritalStatus}
            options={optionsOf(MARITAL_NAMES)}
            onChange={(maritalStatus) => v({ maritalStatus })}
          />
          <TextField
            label="Religion"
            value={voluntary.religion}
            onChange={(religion) => v({ religion })}
          />
          <TextField
            label="Place of birth"
            value={voluntary.placeOfBirth}
            onChange={(placeOfBirth) => v({ placeOfBirth })}
          />
          <TextField
            label="Other names you have used"
            value={voluntary.otherNames}
            onChange={(otherNames) => v({ otherNames })}
          />
          <TextField
            label="Dependants"
            inputMode="numeric"
            value={
              voluntary.dependants === null || voluntary.dependants === undefined
                ? ''
                : String(voluntary.dependants)
            }
            onChange={(text) => {
              const n = /^\d{1,2}$/.test(text.trim()) ? Number(text.trim()) : null;
              v({ dependants: n });
            }}
          />
        </div>
      </details>

      <div className="field">
        <label htmlFor="notes" className="field-label">
          Anything else forms should know
        </label>
        <textarea
          id="notes"
          rows={3}
          maxLength={1000}
          value={form.notes ?? ''}
          onChange={(e) => set({ notes: e.target.value })}
        />
      </div>
    </div>
  );
}
