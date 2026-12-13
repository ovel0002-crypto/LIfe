/** All configuration comes from environment variables (see .env.example at repo root). */
export const config = {
  port: Number(process.env.PORT ?? 8787),
  host: process.env.HOST ?? "0.0.0.0",
  /** Postgres URL. Unset = embedded PGlite in LIFE_DATA_DIR (one container, zero setup). */
  databaseUrl: process.env.DATABASE_URL,
  dataDir: process.env.LIFE_DATA_DIR ?? "./data",
  /** Single-user token for the API and for Duet's custom connector. Unset = local dev only. */
  apiToken: process.env.LIFE_API_TOKEN,
  /** Public base URL (shown in Settings as the connector URL to paste into Duet). */
  publicUrl: process.env.LIFE_PUBLIC_URL,
  /** Shared secret of the Outgoing Webhook your admin creates in Tamarin's dashboard. */
  tamarinSecret: process.env.TAMARIN_WEBHOOK_SECRET,
  /** Serve the built PWA from here, if present. */
  appDir: process.env.LIFE_APP_DIR ?? "../app/dist",
};
