import express from 'express';
import type Database from 'better-sqlite3';
import { createEvaluationRouter } from './evaluationRoutes.ts';
import { createEventRouter } from './eventRoutes.ts';
import { createEvidenceRouter } from './evidenceRoutes.ts';
import { createMarketRouter } from './marketRoutes.ts';
import { createPortfolioRouter } from './portfolioRoutes.ts';
import { createResearchRouter } from './researchRoutes.ts';
import { createWorkspaceRouter } from './workspaceRoutes.ts';

export function createApiRouter(db: Database.Database): express.Router {
  const router = express.Router();
  router.use(createWorkspaceRouter(db));
  router.use(createMarketRouter(db));
  router.use(createResearchRouter(db));
  router.use(createEvidenceRouter(db));
  router.use(createPortfolioRouter(db));
  router.use(createEventRouter(db));
  router.use(createEvaluationRouter(db));
  return router;
}

