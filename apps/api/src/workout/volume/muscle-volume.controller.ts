import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { JwtPayload } from '../../auth/strategies/jwt.strategy.js';
import { MuscleVolumeService } from './muscle-volume.service.js';
import {
  GetHeatmapQueryDto,
  GetThresholdsQueryDto,
  UpsertMuscleThresholdsDto,
} from './dto/muscle-volume.dto.js';

@UseGuards(JwtAuthGuard)
@Controller(['workout/volume', 'workouts/volume'])
export class MuscleVolumeController {
  constructor(private readonly muscleVolumeService: MuscleVolumeService) {}

  @Get('heatmap')
  getHeatmap(
    @CurrentUser() user: JwtPayload,
    @Query() query: GetHeatmapQueryDto,
  ) {
    return this.muscleVolumeService.getHeatmap(user.sub, query);
  }

  @Get('thresholds')
  getThresholds(
    @CurrentUser() user: JwtPayload,
    @Query() query: GetThresholdsQueryDto,
  ) {
    return this.muscleVolumeService.getThresholds(user.sub, query.mesocycleKey);
  }

  @Put('thresholds')
  upsertThresholds(
    @CurrentUser() user: JwtPayload,
    @Body() dto: UpsertMuscleThresholdsDto,
  ) {
    return this.muscleVolumeService.upsertThresholds(user.sub, dto);
  }

  @Delete('thresholds/:muscleGroup')
  deleteThreshold(
    @CurrentUser() user: JwtPayload,
    @Param('muscleGroup') muscleGroup: string,
    @Query() query: GetThresholdsQueryDto,
  ) {
    return this.muscleVolumeService.deleteThreshold(
      user.sub,
      muscleGroup,
      query.mesocycleKey,
    );
  }
}
