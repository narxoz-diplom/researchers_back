import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ISSUE_SEVERITIES,
  REVIEW_CRITERIA,
  REVIEW_VERDICTS,
} from '../article-review.constants';
import type {
  IssueSeverity,
  ReviewCriterion,
  ReviewVerdict,
} from '../article-review.constants';

export class ArticleReviewStatusDto {
  @ApiProperty({ description: 'False until an admin saves the Gemini key' })
  available!: boolean;

  @ApiProperty({ description: 'Reviews allowed this month' })
  limit!: number;

  @ApiProperty()
  remaining!: number;
}

export class ArticleReviewCriterionDto {
  @ApiProperty({ enum: REVIEW_CRITERIA })
  criterion!: ReviewCriterion;

  @ApiProperty({ minimum: 1, maximum: 5 })
  score!: number;

  @ApiProperty()
  comment!: string;
}

export class ArticleReviewIssueDto {
  @ApiProperty({ enum: ISSUE_SEVERITIES })
  severity!: IssueSeverity;

  @ApiProperty({ description: 'Part of the manuscript the issue is in' })
  section!: string;

  @ApiProperty()
  problem!: string;

  @ApiPropertyOptional({
    description: 'Exact words of the manuscript; left out when not found in it',
  })
  quote?: string;

  @ApiProperty()
  fix!: string;
}

export class ArticleReviewDto {
  @ApiProperty({ enum: REVIEW_VERDICTS })
  verdict!: ReviewVerdict;

  @ApiProperty()
  summary!: string;

  @ApiProperty({ type: [ArticleReviewCriterionDto] })
  criteria!: ArticleReviewCriterionDto[];

  @ApiProperty({ type: [String] })
  strengths!: string[];

  @ApiProperty({ type: [ArticleReviewIssueDto] })
  issues!: ArticleReviewIssueDto[];

  @ApiProperty({ description: 'Reviews left this month' })
  remaining!: number;
}
