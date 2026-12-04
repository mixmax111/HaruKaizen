import { BadRequestException } from '@nestjs/common';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, IsObject } from 'class-validator';

export enum PortabilityTarget {
  MEASUREMENTS = 'MEASUREMENTS',
  NUTRITION_LOGS = 'NUTRITION_LOGS',
  WORKOUT_LOGS = 'WORKOUT_LOGS',
}

export enum ExportTarget {
  MEASUREMENTS = 'MEASUREMENTS',
  NUTRITION_LOGS = 'NUTRITION_LOGS',
  WORKOUT_LOGS = 'WORKOUT_LOGS',
  ALL_JSON = 'ALL_JSON',
}

export enum DuplicateStrategy {
  SKIP = 'SKIP',
  OVERWRITE = 'OVERWRITE',
}

export class ImportCsvDto {
  @IsEnum(PortabilityTarget)
  target: PortabilityTarget;

  @IsOptional()
  @IsString()
  csvContent?: string;

  @IsOptional()
  @Transform(({ value }) => {
    if (value === undefined || value === null || value === '') {
      return undefined;
    }
    if (typeof value === 'string') {
      try {
        const parsed = JSON.parse(value);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          throw new BadRequestException('columnMapping deve essere un oggetto JSON valido.');
        }
        return parsed;
      } catch (err) {
        if (err instanceof BadRequestException) throw err;
        throw new BadRequestException('columnMapping contiene JSON non valido.');
      }
    }
    return value;
  })
  @IsObject()
  columnMapping?: Record<string, string>;

  @IsOptional()
  @IsEnum(DuplicateStrategy)
  duplicateStrategy?: DuplicateStrategy;
}

export class ExportQueryDto {
  @IsEnum(ExportTarget)
  target: ExportTarget;
}

