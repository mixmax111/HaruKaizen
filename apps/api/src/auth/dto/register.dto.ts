import { IsEmail, IsString, MinLength, MaxLength, IsOptional } from 'class-validator';
import { Transform } from 'class-transformer';

export class RegisterDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'Email non valida' })
  email: string;

  @IsString()
  @MinLength(8, { message: 'La password deve essere di almeno 8 caratteri' })
  @MaxLength(128)
  password: string;

  @IsOptional()
  @IsString()
  altchaPayload?: string;
}
