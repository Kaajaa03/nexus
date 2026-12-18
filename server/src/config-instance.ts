import { loadConfig, ConfigError } from "./config.ts";

function init() {
  try {
    return loadConfig();
  } catch (e) {
    if (e instanceof ConfigError) {
      console.error(`[nexus] Konfigurationsfehler: ${e.message}`);
      process.exit(1);
    }
    throw e;
  }
}
export const config = init();
