// Local development outside Replit: `pnpm dev` from the repo root.
// Loads .env, starts the API (port 8080) and the web app (port 5173, with /api proxied to the API).
// On Replit you don't need this: the Run button starts both services from .replit-artifact/artifact.toml.
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");
else console.warn("No .env file: copy .env.example to .env and fill in DATABASE_URL and the Clerk keys.");

const missing = ["DATABASE_URL", "CLERK_SECRET_KEY", "VITE_CLERK_PUBLISHABLE_KEY"].filter((k) => !process.env[k]);
if (missing.length) {
  console.error(`Missing required settings: ${missing.join(", ")} (see .env.example).`);
  process.exit(1);
}

const API_PORT = process.env.API_PORT ?? "8080";
const WEB_PORT = process.env.WEB_PORT ?? "5173";
const procs = [
  ["api", ["--filter", "@workspace/api-server", "run", "dev"], { PORT: API_PORT }],
  ["web", ["--filter", "@workspace/learnspace", "run", "dev"], { PORT: WEB_PORT, BASE_PATH: "/", API_PROXY_TARGET: `http://localhost:${API_PORT}` }],
].map(([name, args, env]) => {
  const p = spawn("pnpm", args, { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], shell: process.platform === "win32" });
  for (const stream of [p.stdout, p.stderr]) {
    stream.on("data", (chunk) => {
      for (const line of chunk.toString().split("\n")) if (line.trim()) console.log(`[${name}] ${line}`);
    });
  }
  p.on("exit", (code) => {
    console.log(`[${name}] exited with code ${code}`);
    for (const other of procs) if (other !== p) other.kill();
    process.exit(code ?? 1);
  });
  return p;
});

console.log(`Web app: http://localhost:${WEB_PORT}  ·  API: http://localhost:${API_PORT}/api`);
process.on("SIGINT", () => procs.forEach((p) => p.kill("SIGINT")));
