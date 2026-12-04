import {
  Controller,
  Post,
  Body,
  UseGuards,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { IsNotEmpty, IsString } from 'class-validator';
import { JwtAuthGuard } from '../../auth/guards/jwt-auth.guard.js';
import { CurrentUser } from '../../common/decorators/current-user.decorator.js';
import type { JwtPayload } from '../../auth/strategies/jwt.strategy.js';
import { AiNutritionService } from './ai-nutrition.service.js';

export class EstimateTextDto {
  @IsString()
  @IsNotEmpty()
  description!: string;
}

@Controller('nutrition/ai')
@UseGuards(JwtAuthGuard)
export class AiNutritionController {
  constructor(private readonly aiNutritionService: AiNutritionService) {}

  @Post('estimate-text')
  async estimateText(@CurrentUser() user: JwtPayload, @Body() dto: EstimateTextDto) {
    if (!dto.description) {
      throw new BadRequestException('Descrizione richiesta.');
    }
    return this.aiNutritionService.estimateFromText(user.sub, dto.description);
  }

  @Post('estimate-image')
  @UseInterceptors(FileInterceptor('image', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async estimateImage(
    @CurrentUser() user: JwtPayload,
    @UploadedFile() file: any,
    @Body('prompt') prompt?: string
  ) {
    if (!file || !file.buffer) {
      throw new BadRequestException('Immagine richiesta.');
    }
    return this.aiNutritionService.estimateFromImage(user.sub, file.buffer, prompt);
  }
}

