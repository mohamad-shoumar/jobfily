import { Controller, Get, Header, Inject } from '@nestjs/common';
import type { McpEndpoints } from '../domain/resource.js';
import { ASSISTANT_SCOPES } from '../domain/scopes.js';
import { MCP_ENDPOINTS } from './mcp.tokens.js';

/**
 * Discovery. The web server sends these two well-known paths at the app's origin to the api, as is
 * (apps/web/vite.config.ts; the same in production): the issuer is the origin, and the MCP endpoint
 * is `<origin>/api/mcp`, whose metadata sits at the well-known path with `/api/mcp` inserted.
 */
@Controller('.well-known')
export class WellKnownController {
  constructor(@Inject(MCP_ENDPOINTS) private readonly endpoints: McpEndpoints) {}

  /** OAuth 2.0 Protected Resource Metadata (RFC 9728) for the MCP endpoint. */
  @Get('oauth-protected-resource/api/mcp')
  @Header('Cache-Control', 'public, max-age=3600')
  protectedResource() {
    return {
      resource: this.endpoints.resource,
      authorization_servers: [this.endpoints.issuer],
      scopes_supported: [...ASSISTANT_SCOPES],
      bearer_methods_supported: ['header'],
      resource_name: 'Joblify',
    };
  }

  /**
   * OAuth 2.0 Authorization Server Metadata (RFC 8414). The extension's scope is left out, as the RFC
   * allows: a client that asks for every scope listed here would be refused.
   */
  @Get('oauth-authorization-server')
  @Header('Cache-Control', 'public, max-age=3600')
  authorizationServer() {
    const e = this.endpoints;
    return {
      issuer: e.issuer,
      authorization_endpoint: e.authorization,
      token_endpoint: e.token,
      registration_endpoint: e.registration,
      revocation_endpoint: e.revocation,
      response_types_supported: ['code'],
      response_modes_supported: ['query'],
      grant_types_supported: ['authorization_code', 'refresh_token'],
      code_challenge_methods_supported: ['S256'],
      token_endpoint_auth_methods_supported: ['none'],
      revocation_endpoint_auth_methods_supported: ['none'],
      scopes_supported: [...ASSISTANT_SCOPES],
      client_id_metadata_document_supported: true,
      authorization_response_iss_parameter_supported: true,
    };
  }
}
