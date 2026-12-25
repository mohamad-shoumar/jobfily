-- More scopes for a connection (ADR 014, ADR 018): the tracker and the profile for assistants, and
-- `autofill`, the Jobfily extension's own. The lists equal MCP_SCOPES (modules/mcp/domain/scopes.ts),
-- compared by a test.
alter table mcp_authorization_requests
  drop constraint mcp_authorization_requests_scopes_check,
  add constraint mcp_authorization_requests_scopes_check check (
    cardinality(scopes) >= 1 and array_position(scopes, null) is null
    and scopes <@ array['shortlist:read', 'shortlist:write', 'applications:read',
      'applications:write', 'profile:read', 'profile:write', 'autofill']::text[]);

alter table mcp_grants
  drop constraint mcp_grants_scopes_check,
  add constraint mcp_grants_scopes_check check (
    cardinality(scopes) >= 1 and array_position(scopes, null) is null
    and scopes <@ array['shortlist:read', 'shortlist:write', 'applications:read',
      'applications:write', 'profile:read', 'profile:write', 'autofill']::text[]);

alter table mcp_authorization_codes
  drop constraint mcp_authorization_codes_scopes_check,
  add constraint mcp_authorization_codes_scopes_check check (
    cardinality(scopes) >= 1 and array_position(scopes, null) is null
    and scopes <@ array['shortlist:read', 'shortlist:write', 'applications:read',
      'applications:write', 'profile:read', 'profile:write', 'autofill']::text[]);
