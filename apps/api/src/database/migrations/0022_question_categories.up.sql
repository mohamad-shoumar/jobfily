-- The questions of real application forms, and the category of each (docs/data-model.md; the
-- categories are data in packages/shared/src/question-categories.ts). Shared by all users: a row holds
-- the employer's words, never anyone's answer or who saw them. `pnpm question-inventory` adds the
-- questions; `pnpm categorize-questions` sets a category with the Claude Code CLI, offline; autofill
-- reads it with no model. Category ids are not a CHECK list, so the list can change without a
-- migration: an id taken off it reads as no category. Its model calls are counted in
-- catalog_ai_spend with no posting, under the catalog's daily cap.
create table question_categories (
  -- questionKey() of the question, as saved answers are stored under it.
  question_key   text primary key
    constraint question_categories_question_key_check check (char_length(question_key) between 1 and 500),
  -- The wording seen first, its kind, and a choice's options (shown to the model).
  question       text not null
    constraint question_categories_question_check check (char_length(question) between 1 and 1000),
  kind           text not null
    constraint question_categories_kind_check check (kind in (
      'text', 'long_text', 'number', 'date', 'yes_no', 'choice', 'multi_choice', 'file')),
  options        jsonb not null default '[]'
    constraint question_categories_options_check check (jsonb_typeof(options) = 'array'),
  first_seen_at  timestamptz not null,
  -- A category id, or 'unknown'; null until categorised.
  category       text
    constraint question_categories_category_check check (category ~ '^[a-z][a-z0-9_]{0,59}$'),
  -- What a category with a subject is about ("python", "english").
  subject        text
    constraint question_categories_subject_check check (char_length(subject) between 1 and 100),
  -- Only a confident category is used to fill a form.
  confident      boolean,
  -- The categorizer's version (prompt, category list, model) that set it, and when.
  set_by         text
    constraint question_categories_set_by_check check (char_length(set_by) between 1 and 200),
  categorized_at timestamptz,
  constraint question_categories_set_together_check check (
    (category is null) = (confident is null)
    and (category is null) = (set_by is null)
    and (category is null) = (categorized_at is null)),
  constraint question_categories_subject_with_category_check check (
    subject is null or category is not null)
);

-- The questions still to categorise, in key order.
create index question_categories_to_do_idx on question_categories (question_key)
  where category is null;
