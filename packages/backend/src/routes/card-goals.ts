import { Hono } from "hono";
import { prisma } from "../lib/db";
import { getJstToday } from "../lib/dates";
import { handleRouteError } from "../lib/http";
import {
  cardGoalAmountPayloadSchema,
  cardGoalPayloadSchema,
  cardPaymentSimulationPayloadSchema,
  monthQuerySchema,
} from "../schemas/card-goals";
import { uuidSchema } from "../schemas/fields";
import {
  addCardGoalAmount,
  buildMonthlyReview,
  createCardGoal,
  deleteCardGoal,
  deleteCardGoalAmount,
  getCardGoal,
  listCardGoals,
  simulateCardPayment,
  updateCardGoal,
} from "../services/card-goals";
import { NotFoundError } from "../lib/http";

function goalId(value: string) {
  if (!uuidSchema.safeParse(value).success) throw new NotFoundError("Card goal not found");
  return value;
}

export const cardGoalsRoutes = new Hono()
  .get("/", async (c) => {
    try {
      const creditCardId = c.req.query("creditCardId");
      if (creditCardId !== undefined) uuidSchema.parse(creditCardId);
      return c.json(await listCardGoals(prisma, getJstToday(), creditCardId));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .post("/", async (c) => {
    try {
      const body = cardGoalPayloadSchema.parse(await c.req.json());
      return c.json(await createCardGoal(prisma, body, getJstToday()), 201);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .post("/simulate", async (c) => {
    try {
      const body = cardPaymentSimulationPayloadSchema.parse(await c.req.json());
      return c.json(await simulateCardPayment(prisma, body, getJstToday()));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .get("/monthly-review", async (c) => {
    try {
      const { month } = monthQuerySchema.parse({ month: c.req.query("month") });
      return c.json(await buildMonthlyReview(prisma, month, getJstToday()));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .get("/:id", async (c) => {
    try {
      return c.json(await getCardGoal(prisma, goalId(c.req.param("id")), getJstToday()));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .put("/:id", async (c) => {
    try {
      const id = goalId(c.req.param("id"));
      const body = cardGoalPayloadSchema.parse(await c.req.json());
      return c.json(await updateCardGoal(prisma, id, body, getJstToday()));
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .delete("/:id", async (c) => {
    try {
      await deleteCardGoal(prisma, goalId(c.req.param("id")));
      return c.body(null, 204);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .post("/:id/amounts", async (c) => {
    try {
      const id = goalId(c.req.param("id"));
      const body = cardGoalAmountPayloadSchema.parse(await c.req.json());
      return c.json(await addCardGoalAmount(prisma, id, body, getJstToday()), 201);
    } catch (error) {
      return handleRouteError(c, error);
    }
  })
  .delete("/:id/amounts/:amountId", async (c) => {
    try {
      const id = goalId(c.req.param("id"));
      const amountId = c.req.param("amountId");
      if (!uuidSchema.safeParse(amountId).success) throw new NotFoundError("Card goal amount not found");
      return c.json(await deleteCardGoalAmount(prisma, id, amountId, getJstToday()));
    } catch (error) {
      return handleRouteError(c, error);
    }
  });
