-- When the user asked to be emailed once their field gets jobs (ADR 016). Null unless they asked. It
-- is only for a field with no jobs yet: never with no field or with 'software', the one supported
-- today. It is on the profile row, so deleting the account deletes it (data rule 1).
alter table profiles
  add column field_notify_at timestamptz,
  add constraint profiles_field_notify_at_check check (field_notify_at >= created_at),
  add constraint profiles_field_notify_field_check
    check (field_notify_at is null or (field is not null and field <> 'software'));
