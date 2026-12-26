import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator.js';
import { McpService, type JsonRpcRequest } from './mcp.service.js';
import {
  PersonalTokenGuard,
  type McpAuthenticatedRequest,
} from './personal-token.guard.js';

@Public()
@UseGuards(PersonalTokenGuard)
@Throttle({ default: { limit: 60, ttl: 60000 } })
@Controller('mcp')
export class McpController {
  constructor(private readonly mcpService: McpService) {}

  @Post()
  @HttpCode(HttpStatus.OK)
  handleRpc(@Req() req: McpAuthenticatedRequest, @Body() body: JsonRpcRequest) {
    const auth = req.mcpAuth!;
    return this.mcpService.handleJsonRpc(auth.userId, auth.scopes, body);
  }

  @Get('tools')
  getTools() {
    return {
      readOnly: true,
      tools: this.mcpService.listTools(),
    };
  }

  @Get('context')
  getContext(@Req() req: McpAuthenticatedRequest) {
    return this.mcpService.getWellnessSummary(req.mcpAuth!.userId, 7);
  }
}
