alter table postings drop column posted_at;

alter table jobs drop column title_words;
alter table jobs add column title_words text[] not null default '{}';
