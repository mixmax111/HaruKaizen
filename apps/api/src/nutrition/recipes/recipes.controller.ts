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
import { RecipesService } from './recipes.service.js';
import {
  CreateRecipeDto,
  UpdateRecipeDto,
  LogRecipeDto,
} from './dto/recipe.dto.js';

@Controller('nutrition/recipes')
@UseGuards(JwtAuthGuard)
export class RecipesController {
  constructor(private readonly recipesService: RecipesService) {}

  @Get()
  async list(@CurrentUser() user: JwtPayload) {
    return this.recipesService.list(user.sub);
  }

  @Post()
  async create(@CurrentUser() user: JwtPayload, @Body() dto: CreateRecipeDto) {
    return this.recipesService.create(user.sub, dto);
  }

  @Post('log')
  async logRecipe(@CurrentUser() user: JwtPayload, @Body() dto: LogRecipeDto) {
    return this.recipesService.logRecipe(user.sub, dto);
  }

  @Get(':id')
  async getOne(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.recipesService.findById(user.sub, id);
  }

  @Put(':id')
  async update(
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateRecipeDto
  ) {
    return this.recipesService.update(user.sub, id, dto);
  }

  @Delete(':id')
  async delete(@CurrentUser() user: JwtPayload, @Param('id') id: string) {
    return this.recipesService.delete(user.sub, id);
  }
}

