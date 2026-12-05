-- GET /oauth/authorize is limited per client IP (ADR 014): its windows are counted in
-- mcp_rate_limits under the scope 'authorize', keyed by the SHA-256 of the IP. The list equals
-- LIMIT_SCOPES in modules/mcp/domain/vocabulary.ts; a test compares them.
alter table mcp_rate_limits drop constraint mcp_rate_limits_scope_check;
alter table mcp_rate_limits add constraint mcp_rate_limits_scope_check
  check (scope in ('connection', 'registration', 'authorize'));
