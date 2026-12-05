import 'reflect-metadata';
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { ExperienceMode } from '@harukaizen/shared';
import { SettingsService } from './settings.service.js';
import { UpdateSettingsDto } from './dto/update-settings.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CryptoService } from '../crypto/crypto.service.js';

describe('SettingsService', () => {
  let service: SettingsService;
  let mockPrisma: any;
  let mockCrypto: any;

  beforeEach(() => {
    mockPrisma = {
      userSettings: {
        findUnique: vi.fn(),
        update: vi.fn(),
      },
    };
    mockCrypto = {
      encrypt: vi.fn((val: string) => `enc:${val}`),
      decrypt: vi.fn((val: string) => val.replace(/^enc:/, '')),
    };
    service = new SettingsService(
      mockPrisma as unknown as PrismaService,
      mockCrypto as unknown as CryptoService,
    );
  });

  it('findByUserId returns experienceMode and strips llmApiKey into hasApiKey', async () => {
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      id: 'set-1',
      userId: 'user-1',
      llmApiKey: 'enc:secret',
      experienceMode: ExperienceMode.ADVANCED,
      isDarkMode: false,
    });

    const res = await service.findByUserId('user-1');

    expect(res.experienceMode).toBe(ExperienceMode.ADVANCED);
    expect(res.hasApiKey).toBe(true);
    expect((res as any).llmApiKey).toBeUndefined();
  });

  it('findByUserId throws NotFoundException when settings are absent', async () => {
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce(null);
    await expect(service.findByUserId('missing')).rejects.toThrow(NotFoundException);
  });

  it('update updates experienceMode and stamps clientUpdatedAt when omitted', async () => {
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      id: 'set-1',
      userId: 'user-1',
      llmApiKey: null,
      experienceMode: ExperienceMode.SIMPLE,
      clientUpdatedAt: null,
    });
    mockPrisma.userSettings.update.mockResolvedValueOnce({
      id: 'set-1',
      userId: 'user-1',
      llmApiKey: 'enc:my-key',
      experienceMode: ExperienceMode.ADVANCED,
      clientUpdatedAt: new Date(),
    });

    const before = Date.now();
    const res = await service.update('user-1', {
      experienceMode: ExperienceMode.ADVANCED,
      llmApiKey: 'my-key',
    });

    expect(mockCrypto.encrypt).toHaveBeenCalledWith('my-key');
    expect(mockPrisma.userSettings.update).toHaveBeenCalledWith({
      where: { userId: 'user-1' },
      data: expect.objectContaining({
        experienceMode: ExperienceMode.ADVANCED,
        llmApiKey: 'enc:my-key',
        clientUpdatedAt: expect.any(Date),
      }),
    });
    const stamped: Date = mockPrisma.userSettings.update.mock.calls[0][0].data.clientUpdatedAt;
    expect(stamped.getTime()).toBeGreaterThanOrEqual(before - 1000);
    expect(res.experienceMode).toBe(ExperienceMode.ADVANCED);
    expect(res.hasApiKey).toBe(true);
    expect((res as any).llmApiKey).toBeUndefined();
  });

  it('update clamps future clientUpdatedAt to serverNow + 5 minutes', async () => {
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      id: 'set-1',
      userId: 'user-1',
      llmApiKey: null,
      experienceMode: ExperienceMode.SIMPLE,
      clientUpdatedAt: null,
    });
    mockPrisma.userSettings.update.mockImplementationOnce(async ({ data }: any) => ({
      id: 'set-1',
      userId: 'user-1',
      llmApiKey: null,
      ...data,
    }));

    const farFuture = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
    const res = await service.update('user-1', {
      experienceMode: ExperienceMode.ADVANCED,
      clientUpdatedAt: farFuture,
    });

    const stamped: Date = mockPrisma.userSettings.update.mock.calls[0][0].data.clientUpdatedAt;
    expect(stamped.getTime()).toBeLessThanOrEqual(Date.now() + 5 * 60 * 1000 + 2000);
    expect(res.experienceMode).toBe(ExperienceMode.ADVANCED);
  });

  it('update preserves newer server settings when explicit clientUpdatedAt is older (LWW)', async () => {
    const newerServerTime = new Date('2026-12-05T12:00:00.000Z');
    mockPrisma.userSettings.findUnique.mockResolvedValueOnce({
      id: 'set-1',
      userId: 'user-1',
      llmApiKey: 'enc:secret',
      experienceMode: ExperienceMode.ADVANCED,
      clientUpdatedAt: newerServerTime,
    });

    const res = await service.update('user-1', {
      experienceMode: ExperienceMode.SIMPLE,
      clientUpdatedAt: '2026-12-05T11:00:00.000Z',
    });

    expect(mockPrisma.userSettings.update).not.toHaveBeenCalled();
    expect(res.experienceMode).toBe(ExperienceMode.ADVANCED);
    expect(res.hasApiKey).toBe(true);
    expect((res as any).llmApiKey).toBeUndefined();
  });

  describe('UpdateSettingsDto validation', () => {
    it('accepts valid experienceMode and clientUpdatedAt ISO date string', async () => {
      const dto = plainToInstance(UpdateSettingsDto, {
        experienceMode: ExperienceMode.ADVANCED,
        clientUpdatedAt: '2026-12-05T12:00:00.000Z',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('rejects invalid experienceMode and invalid clientUpdatedAt', async () => {
      const dto = plainToInstance(UpdateSettingsDto, {
        experienceMode: 'ULTRA_PRO',
        clientUpdatedAt: 'not-an-iso-date',
      });
      const errors = await validate(dto);
      const props = errors.map((e) => e.property);
      expect(props).toContain('experienceMode');
      expect(props).toContain('clientUpdatedAt');
    });
  });
});
