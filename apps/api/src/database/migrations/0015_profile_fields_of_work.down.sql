-- Back to the developer fields of 0014. A field that list does not have is cleared (null means "no
-- field picked"); 'software' stays. The old fields mapped to 'software' by the up do not come back.
alter table profiles drop constraint profiles_field_check;

update profiles
set field = null
where field in ('sales_marketing', 'finance', 'healthcare', 'arts_media', 'law',
  'education_social');

alter table profiles
  add constraint profiles_field_check check (field in ('software', 'ai_ml', 'data', 'infrastructure',
    'security', 'quality', 'customer_engineering', 'management'));
