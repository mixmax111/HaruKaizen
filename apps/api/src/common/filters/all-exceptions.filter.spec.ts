import { describe, it, expect, vi, beforeEach } from 'vitest';
import { ArgumentsHost, HttpException, HttpStatus, Logger } from '@nestjs/common';
import { AllExceptionsFilter } from './all-exceptions.filter.js';

function createMockHost(method = 'POST', url = '/api/v1/auth/login/2fa') {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const host = {
    switchToHttp: () => ({
      getResponse: () => ({ status }),
      getRequest: () => ({ method, url }),
    }),
  } as unknown as ArgumentsHost;
  return { host, status, json };
}

describe('AllExceptionsFilter', () => {
  let filter: AllExceptionsFilter;

  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    filter = new AllExceptionsFilter();
  });

  it('includes error.errorCode when HttpException object response contains a non-empty string errorCode', () => {
    const { host, status, json } = createMockHost();
    const exception = new HttpException(
      { message: 'Codice TOTP non valido.', errorCode: 'INVALID_2FA_CODE' },
      HttpStatus.UNAUTHORIZED,
    );

    filter.catch(exception, host);

    expect(status).toHaveBeenCalledWith(401);
    const body = json.mock.calls[0][0] as { error: Record<string, unknown> };
    expect(body.error.code).toBe('HTTP_401');
    expect(body.error.errorCode).toBe('INVALID_2FA_CODE');
    expect(body.error.message).toBe('Codice TOTP non valido.');
    expect(body.error.path).toBe('/api/v1/auth/login/2fa');
    expect(typeof body.error.timestamp).toBe('string');
  });

  it('omits error.errorCode when HttpException response is a plain string or lacks errorCode', () => {
    const hostA = createMockHost();
    filter.catch(new HttpException('Unauthorized', HttpStatus.UNAUTHORIZED), hostA.host);
    const bodyA = hostA.json.mock.calls[0][0] as { error: Record<string, unknown> };
    expect(bodyA.error.code).toBe('HTTP_401');
    expect('errorCode' in bodyA.error).toBe(false);
    expect(bodyA.error.message).toBe('Unauthorized');

    const hostB = createMockHost();
    filter.catch(new HttpException({ message: 'Forbidden' }, HttpStatus.FORBIDDEN), hostB.host);
    const bodyB = hostB.json.mock.calls[0][0] as { error: Record<string, unknown> };
    expect(bodyB.error.code).toBe('HTTP_403');
    expect('errorCode' in bodyB.error).toBe(false);
  });

  it('omits error.errorCode when errorCode is empty or non-string and handles null response safely', () => {
    const hostEmpty = createMockHost();
    filter.catch(
      new HttpException({ message: 'Bad', errorCode: '' }, HttpStatus.BAD_REQUEST),
      hostEmpty.host,
    );
    const bodyEmpty = hostEmpty.json.mock.calls[0][0] as { error: Record<string, unknown> };
    expect('errorCode' in bodyEmpty.error).toBe(false);

    const hostNum = createMockHost();
    filter.catch(
      new HttpException({ message: 'Bad', errorCode: 123 }, HttpStatus.BAD_REQUEST),
      hostNum.host,
    );
    const bodyNum = hostNum.json.mock.calls[0][0] as { error: Record<string, unknown> };
    expect('errorCode' in bodyNum.error).toBe(false);

    const hostNull = createMockHost();
    const nullRespException = new HttpException('Null body', HttpStatus.UNAUTHORIZED);
    vi.spyOn(nullRespException, 'getResponse').mockReturnValue(null as unknown as string);
    filter.catch(nullRespException, hostNull.host);
    const bodyNull = hostNull.json.mock.calls[0][0] as { error: Record<string, unknown> };
    expect(bodyNull.error.code).toBe('HTTP_401');
    expect(bodyNull.error.message).toBe('Null body');
    expect('errorCode' in bodyNull.error).toBe(false);
  });
});
