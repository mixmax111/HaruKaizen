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
      await prisma.muscleVolumeThreshold.deleteMany({ where: { userId } });
      await prisma.exercise.deleteMany({ where: { createdByUserId: userId } });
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

  it('persists Sprint 8 workout log/plan superset blocks, exerciseId resolution, muscle inference, and UPSERT_MUSCLE_THRESHOLD lifecycle on PG17', async () => {
    const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const user = await prisma.user.create({
      data: {
        email: `sync_s8_${suffix}@test.local`,
        authProvider: 'local',
        birthDate: new Date('1992-01-01'),
      },
    });
    createdUserIds.push(user.id);

    const exChest = await prisma.exercise.create({
      data: {
        name: `S8Chest_${suffix}`,
        category: 'CHEST',
        primaryMuscleGroup: 'CHEST',
        secondaryMuscleGroups: ['FRONT_DELT', 'TRICEPS'],
        isUnilateral: false,
        defaultMetValue: 6.0,
        createdByUserId: null,
        isVerified: true,
      },
    });
    const exBack = await prisma.exercise.create({
      data: {
        name: `S8Back_${suffix}`,
        category: 'BACK',
        primaryMuscleGroup: 'UPPER_BACK',
        secondaryMuscleGroups: ['LATS', 'BICEPS'],
        isUnilateral: false,
        defaultMetValue: 6.0,
        createdByUserId: null,
        isVerified: true,
      },
    });
    createdExerciseIds.push(exChest.id, exBack.id);

    const t1 = new Date(Date.now() - 20_000).toISOString();
    const t2 = new Date(Date.now() - 10_000).toISOString();
    const tStale = new Date(Date.now() - 15_000).toISOString();

    const batchRes = await syncService.processBatchSync(user.id, [
      {
        id: `s8_plan_${suffix}`,
        type: MutationType.CREATE_WORKOUT_PLAN,
        timestamp: t1,
        payload: {
          name: 'S8 Block Plan',
          isActive: true,
          workoutDays: [
            {
              name: 'Day 1',
              orderIndex: 1,
              exercises: [
                {
                  exerciseId: exChest.id,
                  orderIndex: 1,
                  sets: 3,
                  repsTarget: '8-10',
                  restSeconds: 90,
                  blockId: 'blk-s8-plan',
                  blockType: 'SUPERSET',
                  blockPosition: 1,
                  roundRestSeconds: 120,
                  intraBlockRestSeconds: 15,
                },
                {
                  exerciseId: exBack.id,
                  orderIndex: 2,
                  sets: 3,
                  repsTarget: '8-10',
                  restSeconds: 90,
                  blockId: 'blk-s8-plan',
                  blockType: 'SUPERSET',
                  blockPosition: 2,
                  roundRestSeconds: 120,
                  intraBlockRestSeconds: 15,
                },
                {
                  exerciseName: `Custom Alzate Laterali ${suffix}`,
                  category: 'SHOULDERS',
                  orderIndex: 3,
                  sets: 3,
                  repsTarget: '12-15',
                  restSeconds: 60,
                  blockId: 'blk-single-dissolve',
                  blockType: 'SUPERSET',
                  blockPosition: 1,
                  roundRestSeconds: 90,
                },
              ],
            },
          ],
        },
      },
      {
        id: `s8_log_${suffix}`,
        type: MutationType.CREATE_WORKOUT_LOG,
        timestamp: t1,
        payload: {
          dayNameSnapshot: 'S8 Live Session',
          exercises: [
            {
              exerciseId: 'unknown-local-id',
              exerciseNameSnapshot: `S8Back_${suffix}`,
              orderIndex: 2,
              notes: 'Second in orderIndex',
              blockId: 'blk-s8-log',
              blockType: 'SUPERSET',
              blockPosition: 2,
              roundRestSeconds: 100,
              intraBlockRestSeconds: 10,
              sets: [{ orderIndex: 1, setType: 'WORKING', repsCompleted: 10, weightKg: 60 }],
            },
            {
              exerciseId: exChest.id,
              exerciseNameSnapshot: `S8Chest_${suffix}`,
              orderIndex: 1,
              notes: 'First in orderIndex',
              blockId: 'blk-s8-log',
              blockType: 'SUPERSET',
              blockPosition: 1,
              roundRestSeconds: 100,
              intraBlockRestSeconds: 10,
              sets: [{ orderIndex: 1, setType: 'WORKING', repsCompleted: 8, weightKg: 80 }],
            },
          ],
        },
      },
      {
        id: `s8_thr_valid_${suffix}`,
        type: MutationType.UPSERT_MUSCLE_THRESHOLD,
        timestamp: t1,
        payload: {
          muscleGroup: 'CHEST',
          mesocycleKey: '',
          mev: 10,
          mavMin: 14,
          mavMax: 20,
          mrv: 24,
        },
      },
      {
        id: `s8_thr_invalid_${suffix}`,
        type: MutationType.UPSERT_MUSCLE_THRESHOLD,
        timestamp: t1,
        payload: {
          muscleGroup: 'LATS',
          mesocycleKey: '',
          mev: 20,
          mavMin: 12,
          mavMax: 18,
          mrv: 22,
        },
      },
    ]);

    const resultById = new Map(batchRes.results.map((r) => [r.id, r]));
    expect(resultById.get(`s8_plan_${suffix}`)?.status).toBe('SYNCED');
    expect(resultById.get(`s8_log_${suffix}`)?.status).toBe('SYNCED');
    expect(resultById.get(`s8_thr_valid_${suffix}`)?.status).toBe('SYNCED');
    expect(resultById.get(`s8_thr_invalid_${suffix}`)?.status).toBe('FAILED');

    // Verify auto-created custom exercise inferred SIDE_DELT and plan dissolved <2 block
    const createdPlan = await prisma.workoutPlan.findUnique({
      where: { id: resultById.get(`s8_plan_${suffix}`)!.serverId! },
      include: {
        workoutDays: {
          include: {
            exercises: { orderBy: { orderIndex: 'asc' }, include: { exercise: true } },
          },
        },
      },
    });
    const planExercises = createdPlan!.workoutDays[0].exercises;
    expect(planExercises[0].blockType).toBe('SUPERSET');
    expect(planExercises[1].blockType).toBe('SUPERSET');
    expect(planExercises[2].blockType).toBe('STRAIGHT');
    expect(planExercises[2].blockId).toBeNull();
    expect(planExercises[2].exercise.primaryMuscleGroup).toBe('SIDE_DELT');

    // Verify WorkoutLog preserved exerciseId (both direct and by-name fallback), orderIndex, and blocks
    const pull1 = await syncService.pullChanges(user.id);
    expect(pull1.changes.workoutLogs).toHaveLength(1);
    const pulledLogExs = pull1.changes.workoutLogs[0].logExercises;
    expect(pulledLogExs.map((e: any) => e.orderIndex)).toEqual([1, 2]);
    expect(pulledLogExs[0].exerciseId).toBe(exChest.id);
    expect(pulledLogExs[0].exerciseNameSnapshot).toBe(`S8Chest_${suffix}`);
    expect(pulledLogExs[0].blockType).toBe('SUPERSET');
    expect(pulledLogExs[1].exerciseId).toBe(exBack.id);
    expect(pulledLogExs[1].exerciseNameSnapshot).toBe(`S8Back_${suffix}`);
    expect(pull1.changes.muscleVolumeThresholds).toHaveLength(1);
    expect(pull1.changes.muscleVolumeThresholds[0].mev).toBe(10);

    // Update threshold with newer timestamp, reject stale update, then soft-delete and verify delta tombstone
    const updateRes = await syncService.processBatchSync(user.id, [
      {
        id: `s8_thr_valid_${suffix}`,
        type: MutationType.UPSERT_MUSCLE_THRESHOLD,
        timestamp: t2,
        payload: {
          clientSideId: `s8_thr_valid_${suffix}`,
          muscleGroup: 'CHEST',
          mesocycleKey: '',
          mev: 11,
          mavMin: 14,
          mavMax: 20,
          mrv: 24,
        },
      },
    ]);
    expect(updateRes.results[0].status).toBe('SYNCED');

    const staleRes = await syncService.processBatchSync(user.id, [
      {
        id: `s8_thr_valid_${suffix}`,
        type: MutationType.UPSERT_MUSCLE_THRESHOLD,
        timestamp: tStale,
        payload: {
          clientSideId: `s8_thr_valid_${suffix}`,
          muscleGroup: 'CHEST',
          mesocycleKey: '',
          mev: 6,
          mavMin: 12,
          mavMax: 20,
          mrv: 22,
        },
      },
    ]);
    expect(staleRes.results[0].status).toBe('REJECTED_STALE');
    expect(staleRes.results[0].winner.mev).toBe(11);

    const beforeDelete = new Date().toISOString();
    const delRes = await syncService.processBatchSync(user.id, [
      {
        id: `s8_thr_del_${suffix}`,
        type: MutationType.DELETE_RECORD,
        timestamp: new Date(Date.now() + 2000).toISOString(),
        payload: {
          entityType: 'MUSCLE_VOLUME_THRESHOLD',
          clientSideId: `s8_thr_valid_${suffix}`,
        },
      },
    ]);
    expect(delRes.results[0].status).toBe('SYNCED');

    const deltaPull = await syncService.pullChanges(user.id, beforeDelete);
    expect(deltaPull.changes.muscleVolumeThresholds).toHaveLength(1);
    expect(deltaPull.changes.muscleVolumeThresholds[0].deletedAt).not.toBeNull();
  });
});
