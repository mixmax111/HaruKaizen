import {
  Controller,
  Post,
  Get,
  Body,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  UseGuards,
  BadRequestException,
} from '@nestjs/common';
import type { Request, Response } from 'express';
import { Throttle } from '@nestjs/throttler';
import { AuthService } from './auth.service.js';
import { AltchaService } from './altcha.service.js';
import { RegisterDto } from './dto/register.dto.js';
import { LoginDto } from './dto/login.dto.js';
import { Public } from '../common/decorators/public.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import { AuthGuard } from '@nestjs/passport';
import type { JwtPayload } from './strategies/jwt.strategy.js';

const REFRESH_COOKIE_NAME    = 'refresh_token';
const REFRESH_COOKIE_MAX_AGE = 7 * 24 * 60 * 60 * 1000;

@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly altchaService: AltchaService,
  ) {}

  @Public()
  @Get('altcha-challenge')
  getAltchaChallenge() {
    return this.altchaService.generateChallenge();
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  async register(@Body() dto: RegisterDto, @Res({ passthrough: true }) res: Response) {
    if (process.env.NODE_ENV !== 'test' && !dto.altchaPayload) {
      throw new BadRequestException('Proof-of-Work crittografico (ALTCHA) obbligatorio.');
    }
    if (dto.altchaPayload) {
      this.altchaService.verifySolution(dto.altchaPayload);
    }

    const tokens = await this.authService.register(dto);
    this.setRefreshCookie(res, tokens.refreshToken);
    return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @Post('login')
  @HttpCode(HttpStatus.OK)
  async login(@Body() dto: LoginDto, @Res({ passthrough: true }) res: Response) {
    if (process.env.NODE_ENV !== 'test' && !dto.altchaPayload) {
      throw new BadRequestException('Proof-of-Work crittografico (ALTCHA) obbligatorio.');
    }
    if (dto.altchaPayload) {
      this.altchaService.verifySolution(dto.altchaPayload);
    }

    const tokens = await this.authService.login(dto);
    this.setRefreshCookie(res, tokens.refreshToken);
    return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
  }

  @Public()
  @Throttle({ default: { limit: 15, ttl: 60000 } })
  @UseGuards(AuthGuard('jwt-refresh'))
  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  async refresh(@CurrentUser() user: JwtPayload, @Res({ passthrough: true }) res: Response) {
    const tokens = await this.authService.refreshTokens(user);
    this.setRefreshCookie(res, tokens.refreshToken);
    return { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken };
  }

  @Public()
  @Post('logout')
  @HttpCode(HttpStatus.OK)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const headerToken = req.headers?.['x-refresh-token'];
    const bodyToken =
      req.body && typeof req.body === 'object' ? (req.body as Record<string, unknown>).refreshToken : undefined;

    const refreshToken =
      (req.cookies?.[REFRESH_COOKIE_NAME] as string | undefined) ||
      (typeof headerToken === 'string' ? headerToken : undefined) ||
      (typeof bodyToken === 'string' ? bodyToken : undefined);

    await this.authService.logout(refreshToken);
    this.clearRefreshCookie(res);
    return { message: 'Logout eseguito con successo.' };
  }

  private isHttpsCookie(): boolean {
    return (
      process.env.COOKIE_SECURE === 'true' ||
      (process.env.NODE_ENV === 'production' &&
        Boolean(process.env.WEB_ORIGIN && !process.env.WEB_ORIGIN.startsWith('http://')))
    );
  }

  private setRefreshCookie(res: Response, token: string): void {
    const isHttps = this.isHttpsCookie();

    res.cookie(REFRESH_COOKIE_NAME, token, {
      httpOnly: true,
      secure:   isHttps,
      sameSite: isHttps ? 'strict' : 'lax',
      maxAge:   REFRESH_COOKIE_MAX_AGE,
      path:     '/api/v1/auth',
    });
  }

  private clearRefreshCookie(res: Response): void {
    const isHttps = this.isHttpsCookie();

    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure:   isHttps,
      sameSite: isHttps ? 'strict' : 'lax',
      path:     '/api/v1/auth',
    });
  }
}
