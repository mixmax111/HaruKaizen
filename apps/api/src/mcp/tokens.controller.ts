import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/strategies/jwt.strategy.js';
import { CreatePersonalTokenDto } from './dto/tokens.dto.js';
import { TokensService } from './tokens.service.js';

@Controller('tokens')
export class TokensController {
  constructor(private readonly tokensService: TokensService) {}

  @Get()
  list(@CurrentUser() user: JwtPayload) {
    return this.tokensService.listTokens(user.sub);
  }

  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Post()
  @HttpCode(HttpStatus.CREATED)
  create(@CurrentUser() user: JwtPayload, @Body() dto: CreatePersonalTokenDto) {
    return this.tokensService.createToken(user.sub, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.OK)
  revoke(@CurrentUser() user: JwtPayload, @Param('id', ParseUUIDPipe) id: string) {
    return this.tokensService.revokeToken(user.sub, id);
  }
}
