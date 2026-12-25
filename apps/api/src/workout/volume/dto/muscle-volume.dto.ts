import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';
import { AnatomicalMuscleGroup } from '@harukaizen/shared';

const emptyStringToUndefined = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() === '' ? undefined : value;

const emptyToUndefinedNumber = ({ value }: { value: unknown }) => {
  if (value === undefined || value === null) return undefined;
  if (typeof value === 'string' && value.trim() === '') return undefined;
  return Number(value);
};

const trimString = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class GetHeatmapQueryDto {
  @IsOptional()
  @Transform(emptyStringToUndefined)
  @IsDateString()
  from?: string;

  @IsOptional()
  @Transform(emptyStringToUndefined)
  @IsDateString()
  to?: string;

  @IsOptional()
  @Transform(emptyToUndefinedNumber)
  @IsInt()
  @Min(1)
  @Max(52)
  weeks?: number;

  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  mesocycleKey?: string;

  @IsOptional()
  @Transform(emptyToUndefinedNumber)
  @IsNumber()
  @Min(0)
  @Max(1)
  secondaryWeight?: number;
}

export class GetThresholdsQueryDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  mesocycleKey?: string;
}

export class MuscleThresholdEntryDto {
  @IsEnum(AnatomicalMuscleGroup)
  muscleGroup: AnatomicalMuscleGroup;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  mev?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  mavMin?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  mavMax?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  mrv?: number | null;

  @IsOptional()
  @IsString()
  @MaxLength(120)
  clientSideId?: string;

  @IsOptional()
  @Transform(emptyStringToUndefined)
  @IsDateString()
  clientUpdatedAt?: string;
}

export class UpsertMuscleThresholdsDto {
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(120)
  mesocycleKey?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(26)
  @ValidateNested({ each: true })
  @Type(() => MuscleThresholdEntryDto)
  thresholds: MuscleThresholdEntryDto[];
}
