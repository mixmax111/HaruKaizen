import { Injectable, NotFoundException, ForbiddenException, BadRequestException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service.js';
import { DiskStorageService } from './storage/disk-storage.service.js';
import { UploadProgressMediaDto } from './dto/upload-progress-media.dto.js';
import { UploadedFileDto } from './dto/uploaded-file.interface.js';
import * as fs from 'node:fs';

@Injectable()
export class MediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: DiskStorageService,
  ) {}

  async uploadProgressPhoto(
    userId: string,
    file: UploadedFileDto,
    dto: UploadProgressMediaDto,
  ) {
    if (!file) {
      throw new BadRequestException('Nessun file multimediale caricato.');
    }

    const rawClientSideId = dto.clientSideId ?? dto.clientSyncId;
    const clientSideId =
      typeof rawClientSideId === 'string' && rawClientSideId.trim().length > 0
        ? rawClientSideId.trim()
        : undefined;
    const category =
      typeof dto.category === 'string' && dto.category.trim().length > 0
        ? dto.category.trim()
        : null;

    if (clientSideId) {
      const existing = await this.prisma.progressMedia.findUnique({
        where: {
          userId_clientSideId: {
            userId,
            clientSideId,
          },
        },
      });

      if (existing) {
        return {
          media: existing,
          measurement: null,
          clientSideId: existing.clientSideId ?? clientSideId,
          clientSyncId: dto.clientSyncId ?? existing.clientSideId ?? clientSideId,
          deduplicated: true,
        };
      }
    }

    const saved = await this.storage.saveFile(file);
    const parsedCapturedAt = dto.clientCapturedAt ? new Date(dto.clientCapturedAt) : new Date();
    const capturedAt = Number.isNaN(parsedCapturedAt.getTime()) ? new Date() : parsedCapturedAt;

    try {
      return await this.prisma.$transaction(async (tx) => {
        const media = await tx.progressMedia.create({
          data: {
            userId,
            clientSideId,
            mediaUrl: saved.storedFilename,
            mediaType: file.mimetype.startsWith('video') ? 'video' : 'image',
            category,
            createdAt: capturedAt,
          },
        });

        let measurementRecord = null;
        if (dto.weightKg !== undefined) {
          measurementRecord = await tx.measurement.create({
            data: {
              userId,
              weightKg: dto.weightKg,
              bodyFatPercentage: dto.bodyFatPercentage,
              recordedAt: capturedAt,
            },
          });
        }

        return {
          media,
          measurement: measurementRecord,
          clientSideId: media.clientSideId ?? clientSideId,
          clientSyncId: dto.clientSyncId ?? media.clientSideId ?? clientSideId,
        };
      });
    } catch (err: any) {
      await this.storage.deleteFile(saved.storedFilename).catch(() => {});

      if (clientSideId && err?.code === 'P2002') {
        const existing = await this.prisma.progressMedia.findUnique({
          where: {
            userId_clientSideId: {
              userId,
              clientSideId,
            },
          },
        });
        if (existing) {
          return {
            media: existing,
            measurement: null,
            clientSideId: existing.clientSideId ?? clientSideId,
            clientSyncId: dto.clientSyncId ?? existing.clientSideId ?? clientSideId,
            deduplicated: true,
          };
        }
      }

      throw err;
    }
  }

  async findLatestPhoto(userId: string) {
    const latest = await this.prisma.progressMedia.findFirst({
      where: { userId, deletedAt: null, mediaType: 'image' },
      orderBy: { createdAt: 'desc' },
    });

    if (!latest) {
      return null;
    }

    return latest;
  }

  async findAll(userId: string) {
    return this.prisma.progressMedia.findMany({
      where: { userId, deletedAt: null },
      orderBy: { createdAt: 'desc' },
    });
  }

  async getFileStream(userId: string, mediaId: string) {
    const media = await this.prisma.progressMedia.findUnique({
      where: { id: mediaId },
    });

    if (!media || media.deletedAt) {
      throw new NotFoundException('File non trovato.');
    }

    if (media.userId !== userId) {
      throw new ForbiddenException('Non hai i permessi per visualizzare questo file.');
    }

    const filePath = this.storage.getFilePath(media.mediaUrl);
    if (!fs.existsSync(filePath)) {
      throw new NotFoundException('File non presente sul server.');
    }

    return {
      stream: fs.createReadStream(filePath),
      filename: media.mediaUrl,
      mediaType: media.mediaType,
    };
  }

  async remove(userId: string, mediaId: string) {
    const media = await this.prisma.progressMedia.findUnique({
      where: { id: mediaId },
    });

    if (!media || media.deletedAt) {
      throw new NotFoundException('File non trovato.');
    }

    if (media.userId !== userId) {
      throw new ForbiddenException('Non hai i permessi per eliminare questo file.');
    }

    await this.prisma.progressMedia.update({
      where: { id: mediaId },
      data: { deletedAt: new Date() },
    });

    await this.storage.deleteFile(media.mediaUrl);

    return { success: true };
  }
}
