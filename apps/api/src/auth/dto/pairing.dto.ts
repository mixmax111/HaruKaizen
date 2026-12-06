import { IsNotEmpty, IsOptional, IsString } from 'class-validator';

export class PairingExchangeDto {
  @IsString()
  @IsNotEmpty({ message: 'Il codice di pairing è obbligatorio' })
  code!: string;

  @IsOptional()
  @IsString()
  deviceName?: string;
}
