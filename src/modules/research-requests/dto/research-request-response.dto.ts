import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ResearchRequestStatus } from '@prisma/client';

/** Reply to the client after the form is sent: no personal data echoed back. */
export class ResearchRequestCreatedDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  createdAt: Date;
}

export class ResearchRequestDto {
  @ApiProperty()
  id: string;

  @ApiProperty()
  serviceId: string;

  @ApiProperty()
  fullName: string;

  @ApiProperty()
  email: string;

  @ApiPropertyOptional({ nullable: true })
  phone: string | null;

  @ApiPropertyOptional({ nullable: true })
  organization: string | null;

  @ApiProperty()
  problem: string;

  @ApiProperty()
  goal: string;

  @ApiPropertyOptional({ nullable: true })
  dataInfo: string | null;

  @ApiPropertyOptional({ nullable: true })
  deadline: string | null;

  @ApiProperty()
  language: string;

  @ApiProperty({ enum: ResearchRequestStatus })
  status: ResearchRequestStatus;

  @ApiPropertyOptional({ nullable: true })
  adminNote: string | null;

  @ApiPropertyOptional({ nullable: true })
  userId: string | null;

  @ApiProperty()
  createdAt: Date;

  @ApiProperty()
  updatedAt: Date;
}

export class ResearchRequestStatsDto {
  @ApiProperty()
  NEW: number;

  @ApiProperty()
  IN_PROGRESS: number;

  @ApiProperty()
  DONE: number;

  @ApiProperty()
  REJECTED: number;
}
