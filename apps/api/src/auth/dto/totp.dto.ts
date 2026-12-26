import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class EnableTotpDto {
  @IsString()
  @IsNotEmpty({ message: 'Inserisci il codice TOTP a 6 cifre.' })
  code: string;
}

export class DisableTotpDto {
  @IsString()
  @IsNotEmpty({ message: 'Inserisci un codice TOTP o di recupero valido.' })
  code: string;

  @IsOptional()
  @IsString()
  password?: string;
}

export class VerifyTwoFactorLoginDto {
  @IsString()
  @IsNotEmpty({ message: 'Token sfida 2FA mancante.' })
  twoFactorToken: string;

  @IsString()
  @IsNotEmpty({ message: 'Inserisci il codice TOTP o di recupero.' })
  code: string;
}
