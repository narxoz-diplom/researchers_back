import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  TRANSCRIPTION_DEADLINES,
  TRANSCRIPTION_LANGUAGES,
  type TranscriptionDeadline,
  type TranscriptionLanguage,
} from '../research-services.constants';
import { ResearchContactDto, trim, trimOptional } from './research-contact.dto';

/** The «Стенограмма» form: a link to the recording and how it should be transcribed. */
export class CreateTranscriptionRequestDto extends ResearchContactDto {
  @ApiProperty({
    description:
      'Link to the audio or video (YouTube, Google Drive, Яндекс Диск…), open to anyone with the link',
    example: 'https://drive.google.com/file/d/…/view',
  })
  @Transform(trim)
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true },
    { message: 'INVALID_MEDIA_URL' },
  )
  @MaxLength(2000)
  mediaUrl: string;

  @ApiProperty({ enum: TRANSCRIPTION_LANGUAGES, example: 'kk' })
  @IsIn(TRANSCRIPTION_LANGUAGES)
  mediaLanguage: TranscriptionLanguage;

  @ApiPropertyOptional({
    description: 'Approximate length of the recording, in minutes',
    minimum: 1,
    maximum: 6000,
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(6000)
  durationMinutes?: number;

  @ApiPropertyOptional({ enum: TRANSCRIPTION_DEADLINES })
  @IsOptional()
  @IsIn(TRANSCRIPTION_DEADLINES)
  deadline?: TranscriptionDeadline;

  @ApiPropertyOptional({
    description:
      'Wishes: timecodes, speaker names, file format, which part to transcribe',
    maxLength: 2000,
  })
  @IsOptional()
  @Transform(trimOptional)
  @IsString()
  @MaxLength(2000)
  details?: string;
}
