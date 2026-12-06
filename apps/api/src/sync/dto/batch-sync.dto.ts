import {
  ArrayMaxSize,
  IsArray,
  IsEnum,
  IsNotEmpty,
  IsObject,
  IsString,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { MutationType } from '@harukaizen/shared';

export { MutationType };

export class OfflineMutationDto {
  @IsString()
  @IsNotEmpty()
  id!: string; // clientSideId

  @IsEnum(MutationType)
  type!: MutationType;

  @IsString()
  @IsNotEmpty()
  timestamp!: string; // ISO date / clientUpdatedAt

  @IsObject()
  payload!: Record<string, any>;
}

export class BatchSyncDto {
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => OfflineMutationDto)
  mutations!: OfflineMutationDto[];
}
