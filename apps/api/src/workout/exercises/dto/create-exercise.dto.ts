import {
  IsString,
  IsNotEmpty,
  IsOptional,
  IsNumber,
  IsIn,
  Min,
  IsEnum,
  IsArray,
  IsBoolean,
} from 'class-validator';
import { AnatomicalMuscleGroup, ExerciseCategory } from '@harukaizen/shared';

export class CreateExerciseDto {
  @IsString()
  @IsNotEmpty()
  name: string;

  @IsString()
  @IsIn([
    ExerciseCategory.CHEST,
    ExerciseCategory.BACK,
    ExerciseCategory.LEGS,
    ExerciseCategory.SHOULDERS,
    ExerciseCategory.ARMS,
    ExerciseCategory.CORE,
    ExerciseCategory.CARDIO,
  ])
  category: string;

  @IsOptional()
  @IsEnum(AnatomicalMuscleGroup)
  primaryMuscleGroup?: AnatomicalMuscleGroup;

  @IsOptional()
  @IsArray()
  @IsEnum(AnatomicalMuscleGroup, { each: true })
  secondaryMuscleGroups?: AnatomicalMuscleGroup[];

  @IsOptional()
  @IsBoolean()
  isUnilateral?: boolean;

  @IsOptional()
  @IsString()
  equipment?: string;

  @IsNumber()
  @Min(1.0)
  defaultMetValue: number;
}
