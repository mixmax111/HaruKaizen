import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx      = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request  = ctx.getRequest<Request>();

    let status  = HttpStatus.INTERNAL_SERVER_ERROR;
    let message = 'Errore interno del server';
    let code    = 'INTERNAL_ERROR';
    let errorCode: string | undefined;

    if (exception instanceof HttpException) {
      status  = exception.getStatus();
      const res = exception.getResponse();
      if (typeof res === 'string') {
        message = res;
      } else if (res && typeof res === 'object') {
        const body = res as Record<string, unknown>;
        message = (body.message as string) ?? exception.message;
        if (typeof body.errorCode === 'string' && body.errorCode.length > 0) {
          errorCode = body.errorCode;
        }
      } else {
        message = exception.message;
      }
      code = `HTTP_${status}`;
    } else if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      switch (exception.code) {
        case 'P2002': {
          status  = HttpStatus.CONFLICT;
          const target = exception.meta?.target;
          const targetLabel = Array.isArray(target)
            ? target.join(', ')
            : typeof target === 'string'
              ? target
              : 'univoco';
          message = `Il campo '${targetLabel}' è già in uso.`;
          code    = 'UNIQUE_CONSTRAINT';
          break;
        }
        case 'P2025':
          status  = HttpStatus.NOT_FOUND;
          message = 'Risorsa non trovata.';
          code    = 'NOT_FOUND';
          break;
        case 'P2003':
          status  = HttpStatus.BAD_REQUEST;
          message = 'Riferimento a una risorsa non esistente.';
          code    = 'FOREIGN_KEY_VIOLATION';
          break;
        default:
          status  = HttpStatus.BAD_REQUEST;
          message = `Errore database: ${exception.code}`;
          code    = `PRISMA_${exception.code}`;
      }
    } else if (exception instanceof Error) {
      if (process.env.NODE_ENV !== 'production') {
        message = exception.message;
      }
    }

    this.logger.error(
      `[${request.method}] ${request.url} → ${status}`,
      exception instanceof Error ? exception.stack : String(exception),
    );

    response.status(status).json({
      error: {
        code,
        ...(errorCode ? { errorCode } : {}),
        message,
        path:      request.url,
        timestamp: new Date().toISOString(),
      },
    });
  }
}
