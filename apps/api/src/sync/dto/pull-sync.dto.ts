import { Transform } from 'class-transformer';
import { IsISO8601, IsOptional } from 'class-validator';

export class PullSyncDto {
  @IsOptional()
  @Transform(({ value }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  @IsISO8601({}, { message: 'since deve essere una data ISO-8601 valida' })
  since?: string;
}
