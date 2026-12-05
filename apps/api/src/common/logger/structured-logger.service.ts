import { Injectable, LoggerService } from '@nestjs/common';
import pino from 'pino';

@Injectable()
export class StructuredLogger implements LoggerService {
  private readonly logger: pino.Logger;

  constructor() {
    const isProduction = process.env.NODE_ENV === 'production';
    this.logger = pino({
      level: process.env.LOG_LEVEL || 'info',
      formatters: {
        level: (label) => ({ level: label.toUpperCase() }),
      },
      timestamp: pino.stdTimeFunctions.isoTime,
      transport: !isProduction
        ? {
            target: 'pino-pretty',
            options: {
              colorize: true,
              singleLine: false,
              translateTime: 'SYS:standard',
            },
          }
        : undefined,
    });
  }

  private formatMessage(message: unknown): string {
    if (message instanceof Error) {
      return message.stack || message.message;
    }
    if (typeof message === 'string') {
      return message;
    }
    if (message !== null && typeof message === 'object') {
      return JSON.stringify(message);
    }
    return String(message);
  }

  log(message: any, context?: string) {
    this.logger.info({ context }, this.formatMessage(message));
  }

  error(message: any, trace?: string, context?: string) {
    const resolvedTrace = trace ?? (message instanceof Error ? message.stack : undefined);
    this.logger.error({ context, trace: resolvedTrace }, this.formatMessage(message));
  }

  warn(message: any, context?: string) {
    this.logger.warn({ context }, this.formatMessage(message));
  }

  debug(message: any, context?: string) {
    this.logger.debug({ context }, this.formatMessage(message));
  }

  verbose(message: any, context?: string) {
    this.logger.trace({ context }, this.formatMessage(message));
  }
}
