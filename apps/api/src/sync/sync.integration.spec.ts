import { describe, it, expect, beforeEach, afterAll } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import dotenv from 'dotenv';
import path from 'path';
import { SyncService } from './sync.service.js';
import { MutationType } from './dto/batch-sync.dto.js';
import { MediaService } from '../media/media.service.js';
import { DiskStorageService } from '../media/storage/disk-storage.service.js';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });

const connectionString =
  process.env.DATABASE_URL ||
  'postgresql://harukaizen:harukaizen_secret@127.0.0.1:5433/harukaizen_db?schema=public';

const adapter = new PrismaPg({ connectionString });
const prisma = new PrismaClient({ adapter });

describe('Bidirectional Sync & Scoped clientSideId — PG17 Integration Spec', () => {
  let syncService: SyncService;
  let mediaService: MediaService;
  let storageService: DiskStorageService;

  const createdUserIds: string[] = [];
  const createdExerciseIds: string[] = [];
  const createdMediaFiles: string[] = [];

  beforeEach(() => {
    syncService = new SyncService(prisma as any);
    storageService = new DiskStorageService();
    mediaService = new MediaService(prisma as any, storageService);
  });

  afterAll(async () => {
    for (const filename of createdMediaFiles) {
      await storageService.deleteFile(filename).catch(() => {});
    }
    for (const userId of createdUserIds) {
      await prisma.workoutLogSet.deleteMany({
        where: { logExercise: { workoutLog: { userId } } },
      });
      await prisma.workoutLogExercise.deleteMany({
        where: { workoutLog: { userId } },
      });
      await prisma.workoutLog.deleteMany({ where: { userId } });
      await prisma.workoutDayExercise.deleteMany({
        where: { workoutDay: { workoutPlan: { userId } } },
      });
      await prisma.workoutDay.deleteMany({
        where: { workoutPlan: { userId } },
      });
      await prisma.workoutPlan.deleteMany({ where: { userId } });
      await prisma.measurement.deleteMany({ where: { userId } });
      await prisma.progressMedia.deleteMany({ where: { userId } });
      await prisma.userDocument.deleteMany({ where: { userId } });
      await prisma.userSettings.deleteMany({ where: { userId } });
    }
    if (createdExerciseIds.length > 0) {
      await prisma.exercise.deleteMany({
        where: { id: { in: createdExerciseIds } },
      });
    }
    if (createdUserIds.length > 0) {
      await prisma.user.deleteMany({
        where: { id: { in: createdUserIds } },
      });
    }
    await prisma.$disconnect();
  });

  it('allows two different users to use identical clientSideId across Measurement, WorkoutLog, WorkoutPlan, Document, and ProgressMedia without collision', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const userA = await prisma.user.create({
      data: { email: `sync_a_${suffix}@test.local`, authProvider: 'local' },
    });
    const userB = await prisma.user.create({
      data: { email: `sync_b_${suffix}@test.local`, authProvider: 'local' },
    });
    createdUserIds.push(userA.id, userB.id);

    const sharedExercise = await prisma.exercise.create({
      data: {
        name: `SyncBench_${suffix}`,
        category: 'CHEST',
        equipment: 'BARBELL',
        defaultMetValue: 6.0,
        createdByUserId: null,
        isVerified: true,
      },
    });
    createdExerciseIds.push(sharedExercise.id);

    const sharedIds = {
      meas: `shared_meas_${suffix}`,
      wlog: `shared_wlog_${suffix}`,
      doc: `shared_doc_${suffix}`,
      plan: `shared_plan_${suffix}`,
      media: `shared_media_${suffix}`,
    };

    const batchFor = (userId: string) =>
      syncService.processBatchSync(userId, [
        {
          id: sharedIds.meas,
          type: MutationType.CREATE_MEASUREMENT,
          timestamp: '2026-12-06T10:00:00.000Z',
          payload: { weightKg: 80.5 },
        },
        {
          id: sharedIds.plan,
          type: MutationType.CREATE_WORKOUT_PLAN,
          timestamp: '2026-12-06T10:01:00.000Z',
          payload: {
            name: 'Full Body',
            isActive: true,
            workoutDays: [
              {
                name: 'Day A',
                orderIndex: 1,
                exercises: [
                  {
                    exerciseId: sharedExercise.id,
                    sets: 3,
                    repsTarget: '8-10',
                    restSeconds: 90,
                  },
                ],
              },
            ],
          },
        },
        {
          id: sharedIds.wlog,
          type: MutationType.CREATE_WORKOUT_LOG,
          timestamp: '2026-12-06T10:02:00.000Z',
          payload: {
            workoutName: 'Session 1',
            exercises: [
              {
                exerciseName: 'Bench',
                sets: [{ orderIndex: 1, setType: 'WORKING', repsCompleted: 8, weightKg: 80 }],
              },
            ],
          },
        },
        {
          id: sharedIds.doc,
          type: MutationType.CREATE_DOCUMENT_TEXT,
          timestamp: '2026-12-06T10:03:00.000Z',
          payload: { title: 'Note', content: 'Bloodwork normal' },
        },
      ]);

    const [resA, resB] = await Promise.all([batchFor(userA.id), batchFor(userB.id)]);
    expect(resA.results.every((r) => r.status === 'SYNCED')).toBe(true);
    expect(resB.results.every((r) => r.status === 'SYNCED')).toBe(true);

    // Media upload idempotency across two users with same clientSideId and retry for userA
    const fakeFile = {
      fieldname: 'file',
      originalname: 'check.png',
      encoding: '7bit',
      mimetype: 'image/png',
      size: 16,
      buffer: Buffer.from('fake-png-bytes!!'),
    };
    const mediaA1 = await mediaService.uploadProgressPhoto(userA.id, fakeFile, {
      clientSideId: sharedIds.media,
      category: 'FRONT',
    });
    createdMediaFiles.push(mediaA1.media.mediaUrl);

    const mediaA2 = await mediaService.uploadProgressPhoto(userA.id, fakeFile, {
      clientSideId: sharedIds.media,
      category: 'FRONT',
    });
    expect(mediaA2.media.id).toBe(mediaA1.media.id);
    expect((mediaA2 as any).deduplicated).toBe(true);

    const mediaB1 = await mediaService.uploadProgressPhoto(userB.id, fakeFile, {
      clientSideId: sharedIds.media,
      category: 'SIDE',
    });
    createdMediaFiles.push(mediaB1.media.mediaUrl);
    expect(mediaB1.media.id).not.toBe(mediaA1.media.id);

    // UPDATE_PROFILE + DELETE_RECORD + pullChanges verification
    const profileSync = await syncService.processBatchSync(userA.id, [
      {
        id: `upd_prof_${suffix}`,
        type: MutationType.UPDATE_PROFILE,
        timestamp: new Date(Date.now() + 2000).toISOString(),
        payload: { heightCm: 182, sex: 'M', lifestyleMultiplier: 1.55, birthDate: '1993-05-01' },
      },
      {
        id: `del_meas_${suffix}`,
        type: MutationType.DELETE_RECORD,
        timestamp: new Date(Date.now() + 3000).toISOString(),
        payload: { entityType: 'MEASUREMENT', clientSideId: sharedIds.meas },
      },
    ]);
    expect(profileSync.results.map((r) => r.status)).toEqual(['SYNCED', 'SYNCED']);

    // User B cannot delete User A's plan
    const crossDelete = await syncService.processBatchSync(userB.id, [
      {
        id: `del_cross_${suffix}`,
        type: MutationType.DELETE_RECORD,
        timestamp: new Date(Date.now() + 4000).toISOString(),
        payload: { entityType: 'WORKOUT_PLAN', entityId: resA.results[1].serverId },
      },
    ]);
    expect(crossDelete.results[0].status).toBe('FAILED');

    const pullA = await syncService.pullChanges(userA.id);
    expect(pullA.changes.userProfile?.heightCm).toBe(182);
    expect(pullA.changes.progressMedia).toHaveLength(1);
    expect(pullA.changes.progressMedia[0].clientSideId).toBe(sharedIds.media);
    expect(pullA.changes.progressMedia[0].category).toBe('FRONT');
    expect((pullA.changes.progressMedia[0] as any).filePath).toBeUndefined();
    expect(pullA.changes.measurements).toHaveLength(0); // soft-deleted!
  });
});
