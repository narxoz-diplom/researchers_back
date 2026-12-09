import { ApiPropertyOptional } from '@nestjs/swagger';
import { ResearchRequestStatus } from '@prisma/client';
import { Transform } from 'class-transformer';
import { IsEnum, IsOptional, IsString, MaxLength } from 'class-validator';

/** Admin moves a request through its statuses and keeps a private note. */
export class UpdateResearchRequestDto {
  @ApiPropertyOptional({ enum: ResearchRequestStatus })
  @IsOptional()
  @IsEnum(ResearchRequestStatus)
  status?: ResearchRequestStatus;

  @ApiPropertyOptional({
    nullable: true,
    maxLength: 3000,
    description: 'Internal note; empty string clears it',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  )
  @IsString()
  @MaxLength(3000)
  adminNote?: string;
}
