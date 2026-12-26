import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';

export const ALLOWED_READ_ONLY_TOKEN_SCOPES = [
  'mcp:read',
  'nutrition:read',
  'workout:read',
  'biometrics:read',
  'profile:read',
] as const;

export type PersonalTokenScope = (typeof ALLOWED_READ_ONLY_TOKEN_SCOPES)[number];

export class CreatePersonalTokenDto {
  @IsString()
  @IsNotEmpty({ message: 'Inserisci un nome per il token.' })
  @MaxLength(80)
  name: string;

  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(5)
  @IsIn(ALLOWED_READ_ONLY_TOKEN_SCOPES, { each: true })
  scopes?: PersonalTokenScope[];

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(365)
  expiresInDays?: number;
}
