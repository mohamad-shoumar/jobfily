-- Data rule 4: a skill's bit is fixed forever, so a skill is never deleted. The guard in 0002 is a
-- row trigger, and TRUNCATE fires no row trigger: this statement trigger refuses it too. Only the
-- table's owner can switch it off, on purpose (ALTER TABLE skills DISABLE TRIGGER).
create function skills_never_truncated() returns trigger language plpgsql as $$
begin
  raise exception 'skills cannot be truncated: a skill keeps its bit forever; set retired_at instead';
end
$$;
create trigger skills_never_truncated
  before truncate on skills
  for each statement execute function skills_never_truncated();
