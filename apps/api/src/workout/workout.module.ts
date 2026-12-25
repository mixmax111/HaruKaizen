import { Module } from '@nestjs/common';
import { ExercisesController } from './exercises/exercises.controller.js';
import { ExercisesService } from './exercises/exercises.service.js';
import { WorkoutPlansController } from './plans/workout-plans.controller.js';
import { WorkoutPlansService } from './plans/workout-plans.service.js';
import { WorkoutLogsController } from './logs/workout-logs.controller.js';
import { WorkoutLogsService } from './logs/workout-logs.service.js';
import { MuscleVolumeController } from './volume/muscle-volume.controller.js';
import { MuscleVolumeService } from './volume/muscle-volume.service.js';

@Module({
  controllers: [
    ExercisesController,
    WorkoutPlansController,
    WorkoutLogsController,
    MuscleVolumeController,
  ],
  providers: [
    ExercisesService,
    WorkoutPlansService,
    WorkoutLogsService,
    MuscleVolumeService,
  ],
  exports: [
    ExercisesService,
    WorkoutPlansService,
    WorkoutLogsService,
    MuscleVolumeService,
  ],
})
export class WorkoutModule {}
