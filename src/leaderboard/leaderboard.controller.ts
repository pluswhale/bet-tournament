import { BadRequestException, Controller, Get, Headers } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiHeader,
  ApiOkResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { z } from 'zod';
import { LeaderboardResponseDto } from './leaderboard.dto.js';
import { LeaderboardService } from './leaderboard.service.js';

const playerIdHeader = z
  .string()
  .min(1)
  .max(64)
  .regex(/^[A-Za-z0-9._:-]+$/)
  .optional();

@ApiTags('leaderboard')
@Controller('leaderboard')
export class LeaderboardController {
  constructor(private readonly leaderboard: LeaderboardService) {}

  @Get()
  @ApiHeader({
    name: 'X-Player-Id',
    required: false,
    description:
      'Player to locate. Set by the API gateway after authentication; clients must not set it themselves.',
  })
  @ApiOkResponse({ type: LeaderboardResponseDto })
  @ApiBadRequestResponse({ description: 'Invalid X-Player-Id' })
  @ApiTooManyRequestsResponse({ description: 'Rate limit exceeded' })
  async get(
    @Headers('x-player-id') rawPlayerId?: string,
  ): Promise<LeaderboardResponseDto> {
    const parsed = playerIdHeader.safeParse(rawPlayerId);
    if (!parsed.success) {
      throw new BadRequestException(
        'X-Player-Id must be 1-64 characters: letters, digits and . _ : -',
      );
    }
    const result = await this.leaderboard.get(parsed.data);
    return { ...result, generatedAt: result.generatedAt.toISOString() };
  }
}
