import { describe, it, expect, vi, beforeEach } from 'vitest';
import { MediaService } from './media.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DiskStorageService } from './storage/disk-storage.service.js';
import { UploadedFileDto } from './dto/uploaded-file.interface.js';

describe('MediaService', () => {
  let service: MediaService;
  let mockPrisma: any;
  let mockStorage: any;

  beforeEach(() => {
    mockStorage = {
      saveFile: vi.fn().mockResolvedValue({
        storedFilename: 'test-uuid-photo.jpg',
        absolutePath: '/uploads/progress/test-uuid-photo.jpg',
      }),
      getFilePath: vi.fn().mockReturnValue('/uploads/progress/test-uuid-photo.jpg'),
      deleteFile: vi.fn().mockResolvedValue(undefined),
    };

    mockPrisma = {
      $transaction: vi.fn().mockImplementation((cb) => cb(mockPrisma)),
      progressMedia: {
        create: vi.fn(),
        findFirst: vi.fn(),
        findMany: vi.fn(),
        findUnique: vi.fn(),
        update: vi.fn(),
      },
      measurement: {
        create: vi.fn(),
      },
    };

    service = new MediaService(mockPrisma as unknown as PrismaService, mockStorage as unknown as DiskStorageService);
  });

  it('should upload progress photo and synchronize weight measurement', async () => {
    const fakeFile: UploadedFileDto = {
      fieldname: 'file',
      originalname: 'front-pose.jpg',
      encoding: '7bit',
      mimetype: 'image/jpeg',
      size: 1024,
      buffer: Buffer.from('fake-image-content'),
    };

    mockPrisma.progressMedia.findUnique.mockResolvedValueOnce(null);
    mockPrisma.progressMedia.create.mockResolvedValueOnce({
      id: 'media-1',
      clientSideId: 'offline-sync-123',
      userId: 'user-1',
      mediaUrl: 'test-uuid-photo.jpg',
      mediaType: 'image',
      category: 'FRONT',
    });

    mockPrisma.measurement.create.mockResolvedValueOnce({
      id: 'meas-1',
      userId: 'user-1',
      weightKg: 78.5,
      bodyFatPercentage: 14.2,
    });

    const result = await service.uploadProgressPhoto('user-1', fakeFile, {
      weightKg: 78.5,
      bodyFatPercentage: 14.2,
      clientSyncId: 'offline-sync-123',
      category: 'FRONT',
    });

    expect(mockPrisma.progressMedia.findUnique).toHaveBeenCalledWith({
      where: {
        userId_clientSideId: {
          userId: 'user-1',
          clientSideId: 'offline-sync-123',
        },
      },
    });
    expect(mockStorage.saveFile).toHaveBeenCalledWith(fakeFile);
    expect(mockPrisma.progressMedia.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId: 'user-1',
        clientSideId: 'offline-sync-123',
        category: 'FRONT',
      }),
    });
    expect(mockPrisma.measurement.create).toHaveBeenCalled();
    expect(result.clientSyncId).toBe('offline-sync-123');
    expect(result.clientSideId).toBe('offline-sync-123');
    expect(result.measurement?.weightKg).toBe(78.5);
  });

  it('deduplicates idempotently via clientSideId without writing duplicate file on retry', async () => {
    const fakeFile: UploadedFileDto = {
      fieldname: 'file',
      originalname: 'side-pose.jpg',
      encoding: '7bit',
      mimetype: 'image/jpeg',
      size: 512,
      buffer: Buffer.from('img'),
    };

    const existingRecord = {
      id: 'media-existing',
      userId: 'user-1',
      clientSideId: 'cs-media-1',
      mediaUrl: 'existing.jpg',
      mediaType: 'image',
      category: 'SIDE',
    };
    mockPrisma.progressMedia.findUnique.mockResolvedValueOnce(existingRecord);

    const res = await service.uploadProgressPhoto('user-1', fakeFile, {
      clientSideId: 'cs-media-1',
      category: 'SIDE',
      weightKg: 80,
    });

    expect(mockStorage.saveFile).not.toHaveBeenCalled();
    expect(mockPrisma.progressMedia.create).not.toHaveBeenCalled();
    expect(mockPrisma.measurement.create).not.toHaveBeenCalled();
    expect(res).toEqual({
      media: existingRecord,
      measurement: null,
      clientSideId: 'cs-media-1',
      clientSyncId: 'cs-media-1',
      deduplicated: true,
    });
  });

  it('cleans up saved file and returns existing record on concurrent P2002 race', async () => {
    const fakeFile: UploadedFileDto = {
      fieldname: 'file',
      originalname: 'back-pose.jpg',
      encoding: '7bit',
      mimetype: 'image/jpeg',
      size: 512,
      buffer: Buffer.from('img'),
    };
    const existingRecord = {
      id: 'media-race-winner',
      userId: 'user-1',
      clientSideId: 'cs-race-1',
      mediaUrl: 'winner.jpg',
      mediaType: 'image',
      category: 'BACK',
    };

    mockPrisma.progressMedia.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce(existingRecord);
    mockPrisma.progressMedia.create.mockRejectedValueOnce({ code: 'P2002' });

    const res = await service.uploadProgressPhoto('user-1', fakeFile, {
      clientSideId: 'cs-race-1',
      category: 'BACK',
    });

    expect(mockStorage.deleteFile).toHaveBeenCalledWith('test-uuid-photo.jpg');
    expect(res.media).toEqual(existingRecord);
    expect((res as any).deduplicated).toBe(true);
  });

  it('should retrieve latest photo for Ghosting Camera', async () => {
    mockPrisma.progressMedia.findFirst.mockResolvedValueOnce({
      id: 'latest-media',
      mediaUrl: 'latest.jpg',
      mediaType: 'image',
    });

    const latest = await service.findLatestPhoto('user-1');
    expect(latest?.id).toBe('latest-media');
  });
});

