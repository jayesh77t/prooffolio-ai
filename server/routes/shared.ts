import type { Request } from 'express';
import { z } from 'zod';




export const PortfolioConfigSchema = z.object({
  max_position_pct: z.number().min(1).max(50),
  max_sector_pct: z.number().min(5).max(80),
  max_drawdown_pct: z.number().min(2).max(50),
  min_cash_reserve_pct: z.number().min(0).max(80),
  max_positions: z.number().int().min(1).max(50),
});

export function parsePagination(
  req: Request,
  defaultLimit = 100,
  maxLimit = 500
): { limit: number; offset: number } {
  const rawLimit = Number(req.query.limit);
  const rawOffset = Number(req.query.offset);
  const limit = Number.isFinite(rawLimit) && rawLimit > 0 ? Math.min(Math.floor(rawLimit), maxLimit) : defaultLimit;
  const offset = Number.isFinite(rawOffset) && rawOffset >= 0 ? Math.floor(rawOffset) : 0;
  return { limit, offset };
}
