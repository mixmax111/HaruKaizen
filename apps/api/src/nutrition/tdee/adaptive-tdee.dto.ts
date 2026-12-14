import { IsIn, IsNumber, IsOptional, IsString } from 'class-validator';

export class CreateAdaptiveCheckInDto {
  @IsOptional()
  @IsNumber()
  windowDays?: number;

  @IsOptional()
  @IsIn(['ACCEPT', 'DISMISS'])
  decision?: 'ACCEPT' | 'DISMISS';

  @IsOptional()
  @IsString()
  clientSideId?: string;
}

export class RespondAdaptiveCheckInDto {
  @IsIn(['ACCEPT', 'DISMISS'])
  decision!: 'ACCEPT' | 'DISMISS';
}
