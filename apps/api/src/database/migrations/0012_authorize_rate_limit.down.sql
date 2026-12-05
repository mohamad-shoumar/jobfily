-- The authorize windows go first: the old list does not allow them. They are counts that expire
-- within a minute, so nothing is lost.
delete from mcp_rate_limits where scope = 'authorize';
alter table mcp_rate_limits drop constraint mcp_rate_limits_scope_check;
alter table mcp_rate_limits add constraint mcp_rate_limits_scope_check
  check (scope in ('connection', 'registration'));
