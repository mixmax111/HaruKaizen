import { Controller, Get, Post, Delete, Body, Param, Query, ParseUUIDPipe } from '@nestjs/common';
import { NutritionLogsService } from './nutrition-logs.service.js';
import { CreateNutritionLogDto } from './dto/create-nutrition-log.dto.js';
import { CopyDayDto, CopyMealDto, UpsertFavoriteFoodDto } from './dto/fast-log.dto.js';
import { FoodService } from '../food/food.service.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { JwtPayload } from '../../auth/strategies/jwt.strategy.js';

@Controller('nutrition')
export class NutritionLogsController {
  constructor(
    private readonly logsService: NutritionLogsService,
    private readonly foodService: FoodService,
  ) {}

  @Get('barcode/:barcode')
  getByBarcode(@Param('barcode') barcode: string) {
    return this.foodService.findByBarcode(barcode);
  }

  @Get('fast-log/favorites')
  getFavorites(@CurrentUser() user: JwtPayload) {
    return this.logsService.getFavorites(user.sub);
  }

  @Post('fast-log/favorites')
  upsertFavorite(
    @CurrentUser() user: JwtPayload,
    @Body() dto: UpsertFavoriteFoodDto,
  ) {
    return this.logsService.upsertFavorite(user.sub, dto);
  }

  @Delete('fast-log/favorites/:foodItemId')
  removeFavorite(
    @CurrentUser() user: JwtPayload,
    @Param('foodItemId', ParseUUIDPipe) foodItemId: string,
  ) {
    return this.logsService.removeFavorite(user.sub, foodItemId);
  }

  @Get('fast-log/recents')
  getRecents(
    @CurrentUser() user: JwtPayload,
    @Query('limit') limit?: string,
  ) {
    const parsed = limit !== undefined ? Number(limit) : 20;
    return this.logsService.getRecents(user.sub, parsed);
  }

  @Post('logs/copy-meal')
  copyMeal(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CopyMealDto,
  ) {
    return this.logsService.copyMeal(user.sub, dto);
  }

  @Post('logs/copy-day')
  copyDay(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CopyDayDto,
  ) {
    return this.logsService.copyDay(user.sub, dto);
  }

  @Post('logs')
  create(
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateNutritionLogDto,
  ) {
    return this.logsService.create(user.sub, dto);
  }

  @Get('logs')
  findByDate(
    @CurrentUser() user: JwtPayload,
    @Query('date') date: string,
  ) {
    const queryDate = date || new Date().toISOString().split('T')[0];
    return this.logsService.findByDate(user.sub, queryDate);
  }

  @Get('summary')
  getSummary(
    @CurrentUser() user: JwtPayload,
    @Query('date') date: string,
  ) {
    const queryDate = date || new Date().toISOString().split('T')[0];
    return this.logsService.getSummary(user.sub, queryDate);
  }

  @Delete('logs/:id')
  remove(
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.logsService.remove(user.sub, id);
  }
}
