import { Controller, Get, Post, Body, Query } from '@nestjs/common';
import { SyncService, BatchSyncResponse, PullSyncResponse } from './sync.service.js';
import { BatchSyncDto } from './dto/batch-sync.dto.js';
import { PullSyncDto } from './dto/pull-sync.dto.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/strategies/jwt.strategy.js';

@Controller('sync')
export class SyncController {
  constructor(private readonly syncService: SyncService) {}

  @Get('pull')
  async pullSync(
    @CurrentUser() user: JwtPayload,
    @Query() query: PullSyncDto,
  ): Promise<PullSyncResponse> {
    return this.syncService.pullChanges(user.sub, query.since);
  }

  @Post('batch')
  async batchSync(
    @CurrentUser() user: JwtPayload,
    @Body() dto: BatchSyncDto,
  ): Promise<BatchSyncResponse> {
    return this.syncService.processBatchSync(user.sub, dto.mutations);
  }
}
