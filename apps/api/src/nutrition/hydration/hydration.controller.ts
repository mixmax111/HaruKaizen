import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { JwtPayload } from '../../auth/strategies/jwt.strategy.js';
import { HydrationService } from './hydration.service.js';
import { CreateHydrationLogDto } from './hydration.dto.js';

@Controller('nutrition/hydration')
@UseGuards(JwtAuthGuard)
export class HydrationController {
  constructor(private readonly hydrationService: HydrationService) {}

  @Get()
  getDailyHydration(
    @CurrentUser() user: JwtPayload,
    @Query('date') date?: string,
  ) {
    const queryDate = date || new Date().toISOString().split('T')[0];
    return this.hydrationService.getDailyHydration(user.sub, queryDate);
  }

  @Post()
  logHydration(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateHydrationLogDto,
  ) {
    return this.hydrationService.logHydration(user.sub, dto);
  }

  @Delete(':id')
  removeHydration(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.hydrationService.removeHydration(user.sub, id);
  }
}
