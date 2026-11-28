// Harden Clerk sign-up against bot registrations, using the managed instance's CLERK_SECRET_KEY.
// Run in the Replit shell, where the key is set:
//
//   node scripts/clerk-harden.mjs                       report only: users with no verified email
//   node scripts/clerk-harden.mjs --apply               block disposable domains and email subaddresses
//   node scripts/clerk-harden.mjs --delete-unverified   delete users with no verified email who never
//                                                       signed in and were created over 24 hours ago
//
// Nothing secret is printed. Restrictions apply to new sign-ups only; existing users keep access.
const API = "https://api.clerk.com/v1";
const key = process.env.CLERK_SECRET_KEY;
if (!key) {
  console.error("CLERK_SECRET_KEY is not set; run this in the Replit shell.");
  process.exit(1);
}

const args = new Set(process.argv.slice(2));
const DAY = 24 * 60 * 60 * 1000;

async function clerk(path, init = {}) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json", ...init.headers },
  });
  if (!res.ok) throw new Error(`${init.method ?? "GET"} ${path} failed: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

async function allUsers() {
  const users = [];
  for (let offset = 0; ; offset += 500) {
    const page = await clerk(`/users?limit=500&offset=${offset}&order_by=-created_at`);
    users.push(...page);
    if (page.length < 500) return users;
  }
}

const verified = (user) => user.email_addresses.some((e) => e.verification?.status === "verified");
const date = (ms) => (ms ? new Date(ms).toISOString().slice(0, 10) : "never");

if (args.has("--apply")) {
  const r = await clerk("/instance/restrictions", {
    method: "PATCH",
    body: JSON.stringify({ block_disposable_email_domains: true, block_email_subaddresses: true }),
  });
  console.log(
    `Restrictions: disposable domains blocked=${r.block_disposable_email_domains}, ` +
      `subaddresses blocked=${r.block_email_subaddresses}, allowlist=${r.allowlist}, blocklist=${r.blocklist}`,
  );
}

const users = await allUsers();
const now = Date.now();
const suspect = users.filter((u) => !verified(u));
console.log(
  `Users: ${users.length} total, ${users.filter((u) => now - u.created_at < 30 * DAY).length} created in the last 30 days, ` +
    `${suspect.length} without a verified email.`,
);
for (const u of suspect) {
  const emails = u.email_addresses.map((e) => e.email_address).join(", ") || "(no email)";
  console.log(`  ${date(u.created_at)}  last sign-in ${date(u.last_sign_in_at)}  ${emails}`);
}

if (args.has("--delete-unverified")) {
  const doomed = suspect.filter((u) => !u.last_sign_in_at && now - u.created_at > DAY);
  for (const u of doomed) await clerk(`/users/${u.id}`, { method: "DELETE" });
  console.log(`Deleted ${doomed.length} user(s); kept ${suspect.length - doomed.length} that signed in or are under 24 hours old.`);
}
