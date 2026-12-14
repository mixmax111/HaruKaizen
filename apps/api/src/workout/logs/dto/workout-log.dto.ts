import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsInt,
  Min,
  Max,
  IsNumber,
  IsIn,
  IsBoolean,
  IsDateString,
  IsArray,
  ArrayMaxSize,
  IsObject,
} from 'class-validator';
import { Transform } from 'class-transformer';
import { SetType } from '@prisma/client';

export class StartWorkoutLogDto {
  @IsString()
  @IsNotEmpty()
  dayNameSnapshot: string; // es. "Giorno A - Petto e Tricipiti"

  @IsOptional()
  @IsString()
  planId?: string;

  @IsOptional()
  @IsDateString()
  date?: string;
}

export class AddLogExerciseDto {
  @IsString()
  @IsNotEmpty()
  exerciseNameSnapshot: string;

  @IsOptional()
  @IsString()
  exerciseId?: string;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsBoolean()
  isExtraExercise?: boolean;
}

export class UpdateLogExerciseNotesDto {
  @IsString()
  notes: string;
}

export class AddLogSetDto {
  @IsInt()
  @Min(1)
  @Max(100)
  orderIndex: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  setOrder?: number;

  @Transform(({ value }) => (typeof value === 'string' && value.toUpperCase() === 'DROP' ? 'DROPSET' : value))
  @IsString()
  @IsIn(['WARMUP', 'WORKING', 'DROPSET', 'FAILURE'])
  setType: SetType;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(500)
  repsCompleted?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(1000)
  weightKg?: number;

  @IsOptional()
  @IsNumber()
  @Min(1)
  @Max(10)
  rpe?: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsString()
  clientSideId?: string;
}

export class FinishWorkoutLogDto {
  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(10000)
  manualCaloriesBurned?: number;
}

export class GhostBatchDto {
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @IsNotEmpty({ each: true })
  exerciseIds: string[];

  @IsOptional()
  @IsObject()
  repsTargets?: Record<string, string>;

  @IsOptional()
  @IsString()
  excludeLogId?: string;
}
