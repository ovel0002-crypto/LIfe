import { buildApp, createServices } from "./app";
import { config } from "./config";
import { openDb } from "./db";

const db = await openDb();
const app = await buildApp(createServices(db));
await app.listen({ port: config.port, host: config.host });
