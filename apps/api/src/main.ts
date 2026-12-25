import { NestFactory } from '@nestjs/core';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module.js';
import { AllExceptionsFilter } from './common/filters/all-exceptions.filter.js';
import { TransformInterceptor } from './common/interceptors/transform.interceptor.js';
import { StructuredLogger } from './common/logger/structured-logger.service.js';

async function bootstrap() {
  const logger = new StructuredLogger();
  const app = await NestFactory.create(AppModule, {
    logger,
    rawBody: true,
  });

  app.use(helmet());
  app.use(cookieParser());

  // CORS autorizzato per host locale, LAN, subnet e client mobile nativi (senza origin)
  const allowedWebOrigin = process.env.WEB_ORIGIN || 'http://localhost:3001';
  const ipv4Octet = '(?:25[0-5]|2[0-4]\\d|1\\d\\d|[1-9]?\\d)';
  const localOrRfc1918HostRegex = new RegExp(
    `^(?:localhost|127\\.0\\.0\\.1|\\[::1\\]|::1|10\\.${ipv4Octet}\\.${ipv4Octet}\\.${ipv4Octet}|192\\.168\\.${ipv4Octet}\\.${ipv4Octet}|172\\.(?:1[6-9]|2\\d|3[0-1])\\.${ipv4Octet}\\.${ipv4Octet})$`,
  );

  const isAllowedCorsOrigin = (origin: string | undefined): boolean => {
    if (!origin || origin === allowedWebOrigin) {
      return true;
    }

    try {
      const parsed = new URL(origin);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        return false;
      }
      return localOrRfc1918HostRegex.test(parsed.hostname.toLowerCase());
    } catch {
      return false;
    }
  };

  app.enableCors({
    origin: (origin: string | undefined, callback: (err: Error | null, allow?: boolean) => void) => {
      // Consenti richieste senza origin (app mobile Expo, curl, Docker probes) o provenienti dal frontend autorizzato
      if (isAllowedCorsOrigin(origin)) {
        callback(null, true);
      } else {
        callback(new Error(`Origine bloccata dalle policy CORS: ${origin}`));
      }
    },
    credentials: true,
  });

  // Global Versioning: /api/v1/
  app.setGlobalPrefix('api');
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());
  app.useGlobalInterceptors(new TransformInterceptor());

  const port = process.env.PORT ?? 3000;
  await app.listen(port, '0.0.0.0');
  logger.log(
    `🚀 HaruKaizen API pronta su: http://localhost:${port}/api/v1 (Healthcheck: http://localhost:${port}/api/v1/health)`,
    'Bootstrap',
  );
}

await bootstrap();
