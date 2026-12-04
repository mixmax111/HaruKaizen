import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
} from '@nestjs/common';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { JwtPayload } from '../../auth/strategies/jwt.strategy.js';
import { MealSlotsService } from './meal-slots.service.js';
import {
  CreateMealSlotDto,
  UpdateMealSlotDto,
  ReorderMealSlotsDto,
  DeleteMealSlotDto,
} from './dto/meal-slot.dto.js';

@Controller('nutrition/meal-slots')
@UseGuards(JwtAuthGuard)
export class MealSlotsController {
  constructor(private readonly mealSlotsService: MealSlotsService) {}

  @Get()
  async list(@CurrentUser() user: JwtPayload) {
    return this.mealSlotsService.list(user.sub);
  }

  @Post()
  async create(@CurrentUser() user: JwtPayload, @Body() dto: CreateMealSlotDto) {
    return this.mealSlotsService.create(user.sub, dto);
  }

  @Put('reorder')
  async reorder(@CurrentUser() user: JwtPayload, @Body() dto: ReorderMealSlotsDto) {
    return this.mealSlotsService.reorder(user.sub, dto);
  }

  @Get(':id')
  async getOne(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.mealSlotsService.findById(user.sub, id);
  }

  @Put(':id')
  async update(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateMealSlotDto
  ) {
    return this.mealSlotsService.update(user.sub, id, dto);
  }

  @Delete(':id')
  async delete(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto?: DeleteMealSlotDto
  ) {
    return this.mealSlotsService.delete(user.sub, id, dto);
  }
}

