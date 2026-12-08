import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsOptional, IsString, Length } from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateFeedbackDto {
  @ApiProperty({ example: 'Айгерім' })
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  name!: string;

  @ApiProperty({ example: 'aigerim@example.com' })
  @Transform(trim)
  @IsEmail()
  email!: string;

  @ApiProperty({ example: 'Курс туралы сұрағым бар…' })
  @Transform(trim)
  @IsString()
  @Length(5, 3000)
  message!: string;

  /** Hidden field: people leave it empty, form-filling bots do not. */
  @ApiPropertyOptional({ description: 'Leave empty' })
  @IsOptional()
  @IsString()
  website?: string;
}
