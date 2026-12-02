import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsOptional, IsIn } from 'class-validator';

export class GenererDocumentDto {
  @ApiProperty({
    description: 'Le type de document à générer',
    example: 'plan_affaires',
    enum: ['plan_affaires', 'budget', 'memoire_technique', 'lettre_motivation'],
    required: false,
  })
  @IsString()
  @IsOptional()
  @IsIn(['plan_affaires', 'budget', 'memoire_technique', 'lettre_motivation'])
  type_document?: string;
}
