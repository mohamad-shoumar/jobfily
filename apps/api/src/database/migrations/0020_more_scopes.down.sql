-- A request or code that asks for a new scope is dropped (they live minutes). A connection loses its
-- new scopes; one left with none (the extension's) is dropped with its tokens.
delete from mcp_authorization_requests where not scopes <@ array['shortlist:read', 'shortlist:write'];
delete from mcp_authorization_codes where not scopes <@ array['shortlist:read', 'shortlist:write'];
delete from mcp_grants where not scopes && array['shortlist:read', 'shortlist:write'];
update mcp_grants
  set scopes = array(select s from unnest(scopes) s where s in ('shortlist:read', 'shortlist:write'))
  where not scopes <@ array['shortlist:read', 'shortlist:write'];

alter table mcp_authorization_requests
  drop constraint mcp_authorization_requests_scopes_check,
  add constraint mcp_authorization_requests_scopes_check check (
    cardinality(scopes) >= 1 and array_position(scopes, null) is null
    and scopes <@ array['shortlist:read', 'shortlist:write']::text[]);

alter table mcp_grants
  drop constraint mcp_grants_scopes_check,
  add constraint mcp_grants_scopes_check check (
    cardinality(scopes) >= 1 and array_position(scopes, null) is null
    and scopes <@ array['shortlist:read', 'shortlist:write']::text[]);

alter table mcp_authorization_codes
  drop constraint mcp_authorization_codes_scopes_check,
  add constraint mcp_authorization_codes_scopes_check check (
    cardinality(scopes) >= 1 and array_position(scopes, null) is null
    and scopes <@ array['shortlist:read', 'shortlist:write']::text[]);
