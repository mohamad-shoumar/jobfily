-- Small key/value table used by the walking skeleton.
create table app_meta (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);
