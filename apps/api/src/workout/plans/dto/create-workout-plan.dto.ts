import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsBoolean,
  IsArray,
  ValidateNested,
  IsInt,
  Min,
  Max,
  IsEnum,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import { Type } from 'class-transformer';
import { WorkoutBlockType } from '@harukaizen/shared';

export class CreateWorkoutDayExerciseDto {
  @IsString()
  @IsNotEmpty()
  exerciseId: string;

  @IsInt()
  @Min(0)
  @Max(100)
  orderIndex: number;

  @IsInt()
  @Min(1)
  @Max(50)
  sets: number;

  @IsString()
  @IsNotEmpty()
  repsTarget: string; // es. "8-12"

  @IsOptional()
  @IsString()
  weightTarget?: string; // es. "80kg" o "RPE 8"

  @IsInt()
  @Min(0)
  @Max(600)
  restSeconds: number;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsString()
  @MaxLength(100)
  blockId?: string | null;

  @IsOptional()
  @IsEnum(WorkoutBlockType)
  blockType?: WorkoutBlockType;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(1)
  @Max(20)
  blockPosition?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(600)
  roundRestSeconds?: number | null;

  @IsOptional()
  @ValidateIf((_, v) => v !== null)
  @IsInt()
  @Min(0)
  @Max(300)
  intraBlockRestSeconds?: number | null;
}

export class CreateWorkoutDayDto {
  @IsString()
  @IsNotEmpty()
  name: string; // es. "Giorno A - Spinta"

  @IsInt()
  @Min(0)
  orderIndex: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateWorkoutDayExerciseDto)
  exercises: CreateWorkoutDayExerciseDto[];
}

export class CreateWorkoutPlanDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsBoolean()
  isPublic?: boolean;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateWorkoutDayDto)
  workoutDays: CreateWorkoutDayDto[];
}
