import {
  IsOptional,
  ValidateIf,
  IsString,
  IsNumber,
  IsInt,
  IsBoolean,
  IsPositive,
  IsIn,
  IsDateString,
  IsObject,
  Min,
  Max,
} from 'class-validator';
import {
  EXPERIENCE_MODE_VALUES,
  ExperienceMode,
  HYDRATION_LIMITS,
} from '@harukaizen/shared';

export class UpdateSettingsDto {
  @IsOptional()
  @IsString()
  llmApiKey?: string;

  @IsOptional()
  @IsString()
  preferredLlmProvider?: string;

  @IsOptional()
  @IsString()
  preferredLlmModel?: string;

  @IsOptional()
  @IsString()
  customLlmBaseUrl?: string;

  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  timezone?: string;

  @ValidateIf((_o, v) => v !== undefined)
  @IsString()
  locale?: string;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  targetWeightKg?: number;

  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  isDarkMode?: boolean;

  @IsOptional()
  @IsString()
  fcmPushToken?: string;

  // Conta Calorie PURO - Nuovi parametri nutrizionali e target
  @ValidateIf((_o, v) => v !== undefined)
  @IsIn(['AUTO', 'MANUAL'])
  targetMode?: 'AUTO' | 'MANUAL';

  @IsOptional()
  @IsNumber()
  @IsPositive()
  targetCalories?: number;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  targetProteinG?: number;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  targetCarbsG?: number;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  targetFatG?: number;

  @IsOptional()
  @IsNumber()
  @IsPositive()
  targetFiberG?: number;

  @ValidateIf((_o, v) => v !== undefined)
  @IsIn(['CUT', 'MAINTENANCE', 'BULK'])
  goalType?: 'CUT' | 'MAINTENANCE' | 'BULK';

  @ValidateIf((_o, v) => v !== undefined)
  @IsNumber()
  @Min(10)
  @Max(25)
  deficitPct?: number;

  @ValidateIf((_o, v) => v !== undefined)
  @IsNumber()
  @Min(5)
  @Max(10)
  surplusPct?: number;

  @ValidateIf((_o, v) => v !== undefined)
  @IsNumber()
  @Min(1.6)
  @Max(2.2)
  proteinPerKg?: number;

  @ValidateIf((_o, v) => v !== undefined)
  @IsNumber()
  @Min(20)
  @Max(35)
  fatPct?: number;

  @ValidateIf((_o, v) => v !== undefined)
  @IsIn(['SIMPLE', 'ACTIVE'])
  calorieBalanceMode?: 'SIMPLE' | 'ACTIVE';

  @ValidateIf((_o, v) => v !== undefined)
  @IsNumber()
  @Min(0)
  @Max(100)
  burnedCalorieRecoveryPct?: number;

  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  isPregnant?: boolean;

  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  isLactating?: boolean;

  @ValidateIf((_o, v) => v !== undefined)
  @IsNumber()
  @Min(1)
  @Max(100)
  aiDailyRequestLimit?: number;

  @ValidateIf((_o, v) => v !== undefined)
  @IsIn(EXPERIENCE_MODE_VALUES)
  experienceMode?: ExperienceMode;

  @ValidateIf((_o, v) => v !== undefined)
  @IsObject()
  targetModeSettings?: Record<string, unknown>;

  @ValidateIf((_o, v) => v !== undefined && v !== null)
  @IsInt()
  @Min(HYDRATION_LIMITS.MIN_TARGET_ML)
  @Max(HYDRATION_LIMITS.MAX_TARGET_ML)
  dailyWaterTargetMl?: number | null;

  @ValidateIf((_o, v) => v !== undefined)
  @IsObject()
  gymPlatePreferences?: Record<string, unknown>;

  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  syncWriteWorkouts?: boolean;

  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  syncWriteWeight?: boolean;

  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  healthConnectEnabled?: boolean;

  @ValidateIf((_o, v) => v !== undefined)
  @IsBoolean()
  appleHealthEnabled?: boolean;

  @ValidateIf((_o, v) => v !== undefined)
  @IsDateString()
  clientUpdatedAt?: string;
}
