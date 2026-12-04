import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MeasurementsService } from './measurements.service.js';

describe('MeasurementsService', () => {
  const mockPrisma = {
    measurement: {
      create: vi.fn(),
      findMany: vi.fn(),
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  };

  let service: MeasurementsService;

  beforeEach(() => {
    vi.clearAllMocks();
    service = new MeasurementsService(mockPrisma as any);
  });

  it('orders findAll by recordedAt desc then createdAt desc so same-day decimal updates appear first', async () => {
    const fakeRows = [
      { id: 'm2', weightKg: 80.5, recordedAt: new Date('2026-12-04'), createdAt: new Date('2026-12-04T12:00:00Z') },
      { id: 'm1', weightKg: 80.0, recordedAt: new Date('2026-12-04'), createdAt: new Date('2026-12-04T08:00:00Z') },
    ];
    mockPrisma.measurement.findMany.mockResolvedValue(fakeRows);

    const result = await service.findAll('user-1');

    expect(mockPrisma.measurement.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', deletedAt: null },
      orderBy: [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
    });
    expect(result[0].weightKg).toBe(80.5);
  });

  it('orders findLatest by recordedAt desc then createdAt desc with limit', async () => {
    mockPrisma.measurement.findMany.mockResolvedValue([]);

    await service.findLatest('user-1', 5);

    expect(mockPrisma.measurement.findMany).toHaveBeenCalledWith({
      where: { userId: 'user-1', deletedAt: null },
      orderBy: [{ recordedAt: 'desc' }, { createdAt: 'desc' }],
      take: 5,
    });
  });

  it('persists decimal weightKg values without truncation', async () => {
    mockPrisma.measurement.create.mockResolvedValue({
      id: 'm3',
      userId: 'user-1',
      weightKg: 80.5,
    });

    const created = await service.create('user-1', {
      weightKg: 80.5,
      recordedAt: '2026-12-04T10:00:00.000Z',
    });

    expect(mockPrisma.measurement.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          userId: 'user-1',
          weightKg: 80.5,
        }),
      }),
    );
    expect(created.weightKg).toBe(80.5);
  });
});
