-- The profile's field becomes a broad field of work (ADR 016). Only 'software' is supported today;
-- the others are kept so we know what people asked for. Every old field was a kind of software work,
-- so each becomes 'software'. The CHECK list equals FIELDS in packages/shared, compared by a test.
alter table profiles drop constraint profiles_field_check;

update profiles
set field = 'software'
where field in ('ai_ml', 'data', 'infrastructure', 'security', 'quality', 'customer_engineering',
  'management');

alter table profiles
  add constraint profiles_field_check check (field in ('software', 'sales_marketing', 'finance',
    'healthcare', 'arts_media', 'law', 'education_social'));
