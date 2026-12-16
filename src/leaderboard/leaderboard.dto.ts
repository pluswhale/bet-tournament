import { ApiProperty } from '@nestjs/swagger';

export class LeaderboardEntryDto {
  @ApiProperty({ example: 1 })
  position: number;

  @ApiProperty({ example: 'player-42' })
  playerId: string;

  @ApiProperty({
    example: 1250,
    description: 'Whole USD won in the tournament',
  })
  points: number;
}

export class LeaderboardResponseDto {
  @ApiProperty({ example: 'winter-cup-2026' })
  tournamentId: string;

  @ApiProperty({ description: 'When the top was read from the database' })
  generatedAt: string;

  @ApiProperty({ type: [LeaderboardEntryDto], maxItems: 100 })
  top: LeaderboardEntryDto[];

  @ApiProperty({
    type: LeaderboardEntryDto,
    nullable: true,
    description:
      'The caller from X-Player-Id; null without the header or without points',
  })
  player: LeaderboardEntryDto | null;
}
