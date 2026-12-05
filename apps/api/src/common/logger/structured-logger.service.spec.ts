import { describe, it, expect, vi } from 'vitest';
import { StructuredLogger } from './structured-logger.service.js';

describe('StructuredLogger', () => {
  it('formats Error instances with stack/message instead of empty JSON object {}', () => {
    const logger = new StructuredLogger();
    const internalPino = (logger as unknown as { logger: { error: ReturnType<typeof vi.fn>; info: ReturnType<typeof vi.fn> } }).logger;
    const errorSpy = vi.spyOn(internalPino, 'error').mockImplementation(() => undefined);

    const err = new Error('Boom startup failure');
    logger.error(err, undefined, 'Bootstrap');

    expect(errorSpy).toHaveBeenCalledTimes(1);
    const [meta, msg] = errorSpy.mock.calls[0];
    expect(meta.context).toBe('Bootstrap');
    expect(meta.trace).toContain('Boom startup failure');
    expect(msg).toContain('Boom startup failure');
    expect(msg).not.toBe('{}');
  });

  it('formats plain objects as JSON and strings directly', () => {
    const logger = new StructuredLogger();
    const internalPino = (logger as unknown as { logger: { info: ReturnType<typeof vi.fn> } }).logger;
    const infoSpy = vi.spyOn(internalPino, 'info').mockImplementation(() => undefined);

    logger.log({ ok: true }, 'Health');
    expect(infoSpy).toHaveBeenCalledWith({ context: 'Health' }, '{"ok":true}');

    logger.log('Ready', 'Bootstrap');
    expect(infoSpy).toHaveBeenCalledWith({ context: 'Bootstrap' }, 'Ready');
  });
});
