import { createLocalServer } from "@/api/localServer";
import { createApp } from "@/app";
import { loadConfig } from "@/config";
import { createMemorySite } from "@/infrastructure/memorySite";
import { createLogger } from "@/lib/logger";

/** `pnpm dev`: the whole app against a site in memory. Forge never loads this file. */
const { port, logLevel } = loadConfig();
const logger = createLogger(logLevel);
const app = createApp(createMemorySite().ports, logger);
const context = { accountId: "preview", extension: { project: { key: "SHOP" } } };

void app.resolvers.addPracticeData({ payload: { spaceId: "1" }, context }).then((reply) => {
  if (!reply.ok) {
    logger.error("practice data could not be added", { reason: reply.error.message });
  }
  createLocalServer(app, logger).listen(port, "127.0.0.1", () => {
    logger.info("ShipGate runs against a site in memory", { port });
  });
});
