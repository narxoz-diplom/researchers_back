import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  RESEARCH_DEADLINES,
  RESEARCH_SERVICE_IDS,
  type ResearchDeadline,
  type ResearchServiceId,
} from '../research-services.constants';
import { ResearchContactDto, trim, trimOptional } from './research-contact.dto';

/** The short form a client fills in on the «Research services» page. */
export class CreateResearchRequestDto extends ResearchContactDto {
  @ApiProperty({ enum: RESEARCH_SERVICE_IDS, example: 'data-analysis' })
  @IsIn(RESEARCH_SERVICE_IDS)
  serviceId: ResearchServiceId;

  @ApiProperty({
    description: 'The problem or situation behind the request',
    minLength: 20,
    maxLength: 3000,
  })
  @Transform(trim)
  @IsString()
  @MinLength(20)
  @MaxLength(3000)
  problem: string;

  @ApiProperty({
    description: 'What the client wants to find out',
    minLength: 10,
    maxLength: 3000,
  })
  @Transform(trim)
  @IsString()
  @MinLength(10)
  @MaxLength(3000)
  goal: string;

  @ApiPropertyOptional({
    description: 'Data the client already has, or who should be surveyed',
    maxLength: 2000,
  })
  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  @MaxLength(2000)
  dataInfo?: string;

  @ApiPropertyOptional({ enum: RESEARCH_DEADLINES })
  @IsOptional()
  @IsIn(RESEARCH_DEADLINES)
  deadline?: ResearchDeadline;
}
