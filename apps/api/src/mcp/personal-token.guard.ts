import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import type { Request } from 'express';
import { TokensService, type AuthenticatedPersonalToken } from './tokens.service.js';

export interface McpAuthenticatedRequest extends Request {
  mcpAuth?: AuthenticatedPersonalToken;
}

@Injectable()
export class PersonalTokenGuard implements CanActivate {
  constructor(private readonly tokensService: TokensService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const req = context.switchToHttp().getRequest<McpAuthenticatedRequest>();
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      throw new UnauthorizedException('Header Authorization Bearer hk_pat_... mancante.');
    }
    const rawToken = authHeader.slice('Bearer '.length).trim();
    req.mcpAuth = await this.tokensService.authenticateToken(rawToken);
    return true;
  }
}
