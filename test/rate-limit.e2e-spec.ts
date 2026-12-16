import { createTestApp } from './support/app.js';

// Its own file: env-based module options are read once per test file.
describe('GET /leaderboard rate limit', () => {
  it('answers 429 above the limit', async () => {
    const app = await createTestApp({
      consumer: false,
      env: { THROTTLE_LIMIT: '3', THROTTLE_TTL_MS: '60000' },
    });
    const codes: number[] = [];
    for (let i = 0; i < 4; i++) {
      codes.push(
        (await app.inject({ method: 'GET', url: '/leaderboard' })).statusCode,
      );
    }
    await app.close();
    expect(codes).toEqual([200, 200, 200, 429]);
  });
});
