import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  Req,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { Public } from '../common/decorators/public.decorator.js';
import { CurrentUser } from '../common/decorators/current-user.decorator.js';
import type { JwtPayload } from '../auth/strategies/jwt.strategy.js';
import type { UploadedFileDto } from '../media/dto/uploaded-file.interface.js';
import {
  GetDailyBiometricsQueryDto,
  ImportWearablesBodyDto,
  PullWearablesSyncQueryDto,
} from './dto/wearables.dto.js';
import { WearablesService } from './wearables.service.js';

interface RawBodyRequest extends Request {
  rawBody?: Buffer;
}

@Controller('wearables')
export class WearablesController {
  constructor(private readonly wearablesService: WearablesService) {}

  private resolveRequestOrigin(req: Request): string | undefined {
    const proto = (req.headers['x-forwarded-proto'] as string | undefined)?.split(',')[0]?.trim() || req.protocol;
    const host = (req.headers['x-forwarded-host'] as string | undefined)?.split(',')[0]?.trim() || req.get('host');
    if (!host) return undefined;
    return `${proto}://${host}`;
  }

  /**
   * Channel A: Public HMAC-SHA256 webhook receiver for Garmin / Open Wearables.
   */
  @Public()
  @Throttle({ default: { limit: 30, ttl: 60000 } })
  @HttpCode(HttpStatus.ACCEPTED)
  @Post('webhook/:userToken')
  async receiveWebhook(
    @Param('userToken') userToken: string,
    @Req() req: RawBodyRequest,
    @Headers('x-signature-256') signatureHeader?: string,
    @Headers('x-timestamp') timestampHeader?: string,
  ) {
    const rawBuffer = req.rawBody ?? (Buffer.isBuffer(req.body) ? req.body : undefined);
    return this.wearablesService.handleWebhook(
      userToken,
      rawBuffer,
      signatureHeader,
      timestampHeader,
    );
  }

  /**
   * Channel B: JWT-authenticated file import (Garmin CSV, JSON, XXE-safe TCX XML, max 10MB).
   */
  @Post('import')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 10 * 1024 * 1024 } }))
  async importWearablesFile(
    @CurrentUser() user: JwtPayload,
    @UploadedFile() file?: UploadedFileDto,
    @Body() body?: ImportWearablesBodyDto,
  ) {
    if (file?.buffer) {
      return this.wearablesService.importFile(
        user.sub,
        file.originalname,
        file.buffer,
        body?.format,
      );
    }
    if (body?.content) {
      return this.wearablesService.importFile(
        user.sub,
        body.filename,
        Buffer.from(body.content, 'utf8'),
        body.format,
      );
    }
    throw new BadRequestException('Carica un file (.csv, .json, .tcx) oppure fornisci "content".');
  }

  @Get('sync')
  async pullSync(
    @CurrentUser() user: JwtPayload,
    @Query() query: PullWearablesSyncQueryDto,
  ) {
    return this.wearablesService.pullSync(user.sub, query);
  }

  @Get('daily')
  async getDaily(
    @CurrentUser() user: JwtPayload,
    @Query() query: GetDailyBiometricsQueryDto,
  ) {
    return this.wearablesService.getDailyBiometrics(user.sub, query.from, query.to);
  }

  @Get('connection')
  async getConnection(
    @CurrentUser() user: JwtPayload,
    @Req() req: Request,
  ) {
    return this.wearablesService.getOrCreateConnection(user.sub, this.resolveRequestOrigin(req));
  }

  @Post('connection/rotate')
  async rotateConnection(
    @CurrentUser() user: JwtPayload,
    @Req() req: Request,
  ) {
    return this.wearablesService.rotateConnectionSecret(user.sub, this.resolveRequestOrigin(req));
  }
}
