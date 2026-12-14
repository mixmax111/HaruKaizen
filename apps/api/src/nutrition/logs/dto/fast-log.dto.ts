import {
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
} from 'class-validator';

export class UpsertFavoriteFoodDto {
  @IsUUID()
  foodItemId!: string;

  @IsOptional()
  @IsString()
  clientSideId?: string;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  defaultQuantityG?: number;

  @IsOptional()
  @IsString()
  defaultMealType?: string;

  @IsOptional()
  @IsNumber()
  pinnedOrder?: number;
}

export class CopyMealDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  sourceDate!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  targetDate!: string;

  @IsOptional()
  @IsUUID()
  sourceMealSlotId?: string;

  @IsOptional()
  @IsString()
  sourceMealType?: string;

  @IsOptional()
  @IsUUID()
  targetMealSlotId?: string;

  @IsOptional()
  @IsString()
  targetMealType?: string;
}

export class CopyDayDto {
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  sourceDate!: string;

  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  targetDate!: string;
}
