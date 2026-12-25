import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { CryptoModule } from '../crypto/crypto.module.js';
import { WearablesController } from './wearables.controller.js';
import { WearablesService } from './wearables.service.js';

@Module({
  imports: [PrismaModule, CryptoModule],
  controllers: [WearablesController],
  providers: [WearablesService],
  exports: [WearablesService],
})
export class WearablesModule {}
