import {
  Controller,
  Get,
  Post,
  Put,
  Body,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { JwtPayload } from '../../auth/strategies/jwt.strategy.js';
import { FoodService } from './food.service.js';
import {
  CreateFoodItemDto,
  UpdateFoodItemDto,
  SyncProviderReferenceDto,
} from './dto/create-food-item.dto.js';

@Controller(['food', 'nutrition/food'])
@UseGuards(JwtAuthGuard)
export class FoodController {
  constructor(private readonly foodService: FoodService) {}

  @Get('barcode/:barcode')
  getByBarcode(
    @Param('barcode') barcode: string,
    @CurrentUser() user?: JwtPayload,
  ) {
    return this.foodService.findByBarcode(barcode, user?.sub);
  }

  @Get('search')
  search(@Query('q') query: string, @CurrentUser() user?: JwtPayload) {
    return this.foodService.search(query || '', user?.sub);
  }

  @Post()
  create(@CurrentUser() user: JwtPayload, @Body() dto: CreateFoodItemDto) {
    return this.foodService.create(user.sub, dto);
  }

  @Put(':id/cow')
  copyOnWrite(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateFoodItemDto,
  ) {
    return this.foodService.copyOnWrite(user.sub, id, dto);
  }

  @Post(':id/restore')
  restoreOriginal(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.foodService.restoreOriginal(user.sub, id);
  }

  @Post('sync-reference')
  syncReference(
    @CurrentUser() user: JwtPayload,
    @Body() dto: SyncProviderReferenceDto,
  ) {
    return this.foodService.syncProviderReference(user.sub, dto);
  }

  @Get(':id')
  getById(@Param('id') id: string, @CurrentUser() user?: JwtPayload) {
    return this.foodService.findById(id, user?.sub);
  }
}
