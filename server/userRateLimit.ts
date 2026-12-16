// Per-person request limit for the busiest read routes (Phase 2 F-25). One signed-in person looping
// reads with no pause reached about 680 requests a second with no limit; other routes already had
// one. Counted per organisation and person, from the verified sign-in. Requests without a sign-in
// are not counted here: on an insurer server they are refused anyway, and on the sample site many
// visitors can share one office address (the sample routes have their own visitor limits).
// 1,200 a minute (20 a second) is far above what a person clicking through the app
// sends, so normal use never sees it. CLAIMTRACE_USER_RATE_PER_MIN can raise it for a load test.
import type express from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { authUserOf } from './auth';

export const USER_RATE_PER_MIN = 1200;

export function userRateLimit(env: NodeJS.ProcessEnv = process.env): express.RequestHandler {
  const fromEnv = Number(env.CLAIMTRACE_USER_RATE_PER_MIN);
  const limit = Number.isInteger(fromEnv) && fromEnv >= 60 && fromEnv <= 100_000 ? fromEnv : USER_RATE_PER_MIN;
  return rateLimit({
    windowMs: 60_000,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skip: (req) => !authUserOf(req)?.user,
    keyGenerator: (req) => {
      const who = authUserOf(req)?.user;
      return who ? `u:${who.tenant_id}:${who.user_id}` : `ip:${ipKeyGenerator(req.ip ?? 'unknown')}`;
    },
    message: { error: 'Too many requests from your session. Wait a minute and try again.', code: 'RATE_LIMITED' },
  });
}
