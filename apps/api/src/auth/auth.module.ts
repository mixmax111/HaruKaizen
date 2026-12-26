import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { CryptoModule } from '../crypto/crypto.module.js';
import { AuthController } from './auth.controller.js';
import { AuthService } from './auth.service.js';
import { AltchaService } from './altcha.service.js';
import { TotpService } from './totp.service.js';
import { JwtStrategy } from './strategies/jwt.strategy.js';
import { JwtRefreshStrategy } from './strategies/jwt-refresh.strategy.js';

@Module({
  imports: [
    PassportModule,
    JwtModule.register({}),
    CryptoModule,
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    AltchaService,
    TotpService,
    JwtStrategy,
    JwtRefreshStrategy,
  ],
  exports: [AuthService, AltchaService, TotpService],
})
export class AuthModule {}
