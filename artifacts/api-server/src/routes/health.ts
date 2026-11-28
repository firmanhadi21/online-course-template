import { Router, type IRouter } from "express";
import { GetFeatureFlagsResponse, HealthCheckResponse } from "@workspace/api-zod";

import { discordConfig } from "../lib/discord-api";
import { isEmailConfigured } from "../lib/email";
import { isMidtransConfigured } from "../lib/midtrans";

const router: IRouter = Router();

router.get("/healthz", (_req, res) => {
  const data = HealthCheckResponse.parse({ status: "ok" });
  res.json(data);
});

/** Optional integrations that are switched on by environment variables, so the front end can hide their buttons. */
export function featureFlags() {
  return {
    payments: isMidtransConfigured(),
    discord: discordConfig().configured,
    email: isEmailConfigured(),
  };
}

router.get("/config/features", (_req, res) => {
  res.json(GetFeatureFlagsResponse.parse(featureFlags()));
});

export default router;
