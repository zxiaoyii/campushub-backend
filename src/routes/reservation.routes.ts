import { Router } from 'express';
import {
  requireAuth,
  requireSelfInBody,
  requireSelfInPath,
} from '../middleware/auth.ts';
import {
  handleCancelReservation,
  handleConfirmReservation,
  handleCreateReservation,
  handleListUserReservations,
} from '../controllers/reservation.controller.ts';

/**
 * Routes for the reservation endpoints in docs/openapi.yaml. Mounted under
 * /api/v1, so the paths below complete the contract's operation paths.
 *
 * Every reservation endpoint is authenticated. Who may touch a given
 * reservation is settled in two places: the guards here reject a request that
 * names another student's id, and the service rejects one that reaches
 * another student's row (src/middleware/auth.ts explains why they are split).
 *
 * /reservations/user/:userId is declared before /reservations/:reservationId/*
 * because Express matches in registration order and the two patterns overlap.
 */
export const reservationRouter: Router = Router();

// POST /api/v1/reservations — createReservation
reservationRouter.post(
  '/reservations',
  requireAuth,
  requireSelfInBody,
  handleCreateReservation,
);

// GET /api/v1/reservations/user/{userId} — listUserReservations
reservationRouter.get(
  '/reservations/user/:userId',
  requireAuth,
  requireSelfInPath,
  handleListUserReservations,
);

// PATCH /api/v1/reservations/{reservationId}/cancel — cancelReservation
reservationRouter.patch(
  '/reservations/:reservationId/cancel',
  requireAuth,
  handleCancelReservation,
);

// PATCH /api/v1/reservations/{reservationId}/confirm — confirmReservation
reservationRouter.patch(
  '/reservations/:reservationId/confirm',
  requireAuth,
  handleConfirmReservation,
);
