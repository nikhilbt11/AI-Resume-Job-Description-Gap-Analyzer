import { existsSync } from "node:fs";
import { createApp } from "./app";

if (existsSync(".env")) process.loadEnvFile();

const port = Number(process.env.PORT ?? 5000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be an integer from 1 through 65535.");
}

const frontendUrl = new URL(process.env.FRONTEND_URL ?? "http://localhost:3000").origin;

createApp(frontendUrl).listen(port, () => {
  console.log(`Resume Gap API listening on http://localhost:${port}`);
});
