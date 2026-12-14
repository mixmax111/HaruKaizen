import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { JwtPayload } from '../../auth/strategies/jwt.strategy.js';
import { AdaptiveTdeeService } from './adaptive-tdee.service.js';
import {
  CreateAdaptiveCheckInDto,
  RespondAdaptiveCheckInDto,
} from './adaptive-tdee.dto.js';

@Controller('nutrition/adaptive-tdee')
export class AdaptiveTdeeController {
  constructor(private readonly adaptiveTdeeService: AdaptiveTdeeService) {}

  @Get()
  getOverview(
    @CurrentUser() user: JwtPayload,
    @Query('windowDays') windowDays?: string,
  ) {
    const parsed = windowDays !== undefined ? Number(windowDays) : 14;
    return this.adaptiveTdeeService.getOverview(user.sub, parsed);
  }

  @Post('check-in')
  createCheckIn(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateAdaptiveCheckInDto,
  ) {
    return this.adaptiveTdeeService.createCheckIn(user.sub, dto);
  }

  @Post('check-in/:id/respond')
  respondToCheckIn(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RespondAdaptiveCheckInDto,
  ) {
    return this.adaptiveTdeeService.respondToCheckIn(user.sub, id, dto);
  }
}
