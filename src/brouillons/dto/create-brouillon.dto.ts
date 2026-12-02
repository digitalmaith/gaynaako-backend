import { ApiProperty } from '@nestjs/swagger';
import { IsUUID, IsNotEmpty } from 'class-validator';

export class CreateBrouillonDto {
  @ApiProperty({
    description: "L'ID de l'opportunité pour laquelle on crée le brouillon",
    example: '9592dc05-f674-bcc1-7594-aa2161120b2a',
  })
  @IsUUID()
  @IsNotEmpty()
  opportuniteId!: string; //
}
