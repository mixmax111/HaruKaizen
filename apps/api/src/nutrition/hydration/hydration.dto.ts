import {
  IsDateString,
  IsInt,
  IsISO8601,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { HYDRATION_LIMITS } from '@harukaizen/shared';

export class CreateHydrationLogDto {
  @IsInt()
  @Min(HYDRATION_LIMITS.MIN_ENTRY_ML)
  @Max(HYDRATION_LIMITS.MAX_ENTRY_ML)
  amountMl!: number;

  @IsISO8601()
  loggedAt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  notes?: string;

  @IsOptional()
  @IsString()
  clientSideId?: string;

  @IsOptional()
  @IsDateString()
  clientUpdatedAt?: string;
}
