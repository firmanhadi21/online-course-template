import { m } from "./i18n";
// Discord's owner connector is deliberately not used here: learners authorize
// this dedicated application, independently of the platform owner's identity.
export class DiscordError extends Error {
  constructor(public statusCode: number, message: string, public retryAfterMs = 60_000, public providerCode?: number) {
    super(message);
  }
}

let limitedUntil = 0;
export function discordConfig() {
  const { DISCORD_CLIENT_ID: clientId, DISCORD_CLIENT_SECRET: clientSecret, DISCORD_BOT_TOKEN: botToken,
    DISCORD_GUILD_ID: guildId, DISCORD_MEMBER_ROLE_ID: roleId, DISCORD_REDIRECT_URI: redirectUri } = process.env;
  const snowflake = (s: string | undefined) => Boolean(s && /^\d{17,24}$/.test(s));
  let validRedirect = false;
  try { const u = new URL(redirectUri!); validRedirect = u.protocol === "https:" && !u.username && !u.password && !u.search && !u.hash && u.pathname === "/api/community/discord/callback"; } catch { /* unconfigured */ }
  return { clientId, clientSecret, botToken, guildId, roleId, redirectUri: redirectUri ?? "",
    configured: snowflake(clientId) && snowflake(guildId) && snowflake(roleId) && Boolean(clientSecret && botToken) && validRedirect,
    serverUrl: snowflake(guildId) ? `https://discord.com/channels/${guildId}` : "https://discord.com",
  };
}
export function discordSyncEnabled() { return process.env.NODE_ENV === "production" && discordConfig().configured; }

export type DiscordRequest = <T>(path: string, init?: RequestInit, bearerToken?: string) => Promise<T>;
export const discordRequest: DiscordRequest = async <T>(path: string, init: RequestInit = {}, bearerToken?: string): Promise<T> => {
  if (Date.now() < limitedUntil) throw new DiscordError(429, m("discord.rateLimited"), limitedUntil - Date.now());
  const headers = new Headers(init.headers);
  headers.set("Authorization", bearerToken ? `Bearer ${bearerToken}` : `Bot ${discordConfig().botToken}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  let res: Response;
  try { res = await fetch(`https://discord.com/api/v10${path}`, { ...init, headers, signal: AbortSignal.timeout(8000) }); }
  catch { throw new DiscordError(502, m("discord.unreachable")); }
  const data = (res.status === 204 ? null : await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (res.status === 429) {
    const seconds = Number(data?.retry_after ?? 60);
    const delay = Number.isFinite(seconds) ? Math.max(1000, Math.min(86_400_000, seconds * 1000)) : 60_000;
    limitedUntil = Date.now() + delay;
    throw new DiscordError(429, m("discord.rateLimited"), delay);
  }
  if (!res.ok) throw new DiscordError(res.status,
    res.status === 403 ? m("discord.checkPermissions") : m("discord.requestFailed"),
    60_000, typeof data?.code === "number" ? data.code : undefined);
  return data as T;
};

type Role = { id: string; name: string; permissions: string; position: number; managed: boolean };
export function roleIsAbove(a: Role, b: Role) {
  return a.position > b.position || (a.position === b.position && BigInt(a.id) < BigInt(b.id));
}
let setupCache: { expires: number; value: { setupReady: boolean; setupMessage: string } } | undefined;
export async function discordSetup(request: DiscordRequest = discordRequest) {
  const config = discordConfig();
  const install = new URL("https://discord.com/oauth2/authorize");
  install.search = new URLSearchParams({ client_id: config.clientId ?? "", scope: "bot", permissions: "268435457",
    guild_id: config.guildId ?? "", disable_guild_select: "true", integration_type: "0" }).toString();
  const base = { configured: config.configured, syncEnabled: discordSyncEnabled(), redirectUri: config.redirectUri,
    installUrl: install.toString(), serverUrl: config.serverUrl };
  if (!config.configured) return { ...base, setupReady: false, setupMessage: m("discord.setupIncomplete") };
  if (request === discordRequest && setupCache && setupCache.expires > Date.now()) return { ...base, ...setupCache.value };
  let value: { setupReady: boolean; setupMessage: string };
  try {
    const [roles, bot] = await Promise.all([
      request<Role[]>(`/guilds/${config.guildId}/roles`),
      request<{ roles: string[] }>(`/guilds/${config.guildId}/members/${config.clientId}`),
    ]);
    const target = roles.find(r => r.id === config.roleId);
    const owned = roles.filter(r => bot.roles.includes(r.id));
    const permissions = roles.filter(r => bot.roles.includes(r.id) || r.id === config.guildId)
      .reduce((bits, r) => bits | BigInt(r.permissions), 0n);
    if (!target || target.managed || target.id === config.guildId) throw new DiscordError(503, m("discord.invalidRole"));
    if (!owned.some(r => roleIsAbove(r, target))) throw new DiscordError(503, m("discord.moveBotRole"));
    if ((permissions & 268435456n) === 0n && (permissions & 8n) === 0n) throw new DiscordError(503, m("discord.needsManageRoles"));
    if ((permissions & 1n) === 0n && (permissions & 8n) === 0n) throw new DiscordError(503, m("discord.needsCreateInvite"));
    value = { setupReady: true, setupMessage: m("discord.setupReady") };
  } catch (error) { value = { setupReady: false, setupMessage: error instanceof DiscordError ? error.message : "Pemeriksaan Discord gagal." }; }
  if (request === discordRequest) setupCache = { expires: Date.now() + 60_000, value };
  return { ...base, ...value };
}
