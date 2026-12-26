import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { TokensController } from './tokens.controller.js';
import { TokensService } from './tokens.service.js';
import { PersonalTokenGuard } from './personal-token.guard.js';
import { McpController } from './mcp.controller.js';
import { McpService } from './mcp.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [TokensController, McpController],
  providers: [TokensService, PersonalTokenGuard, McpService],
  exports: [TokensService, McpService],
})
export class McpModule {}
