import crypto from "node:crypto";
import { promisify } from "node:util";
import { list, put } from "@vercel/blob";

const pbkdf2 = promisify(crypto.pbkdf2);
const COOKIE = "gmn_member_session";
const SESSION_SECONDS = 60 * 60 * 24 * 14;
const ITERATIONS = 310000;

function secret() {
  const token = process.env.BLOB_READ_WRITE_TOKEN;
  if (!token) throw new Error("Member account storage is not configured.");
  return crypto.createHash("sha256").update("GMN-member-auth-v1:" + token).digest();
}
function sign(value) {
  return crypto.createHmac("sha256", secret()).update(value).digest("base64url");
}
function cookieValue(req) {
  const raw = req.headers.cookie || "";
  const part = raw.split(";").map(x => x.trim()).find(x => x.startsWith(COOKIE + "="));
  return part ? decodeURIComponent(part.slice(COOKIE.length + 1)) : "";
}
function setCookie(res, token) {
  res.setHeader("Set-Cookie", `${COOKIE}=${encodeURIComponent(token)}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${SESSION_SECONDS}`);
}
function clearCookie(res) {
  res.setHeader("Set-Cookie", `${COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`);
}
function makeSession(email) {
  const payload = Buffer.from(JSON.stringify({ email, exp: Math.floor(Date.now() / 1000) + SESSION_SECONDS })).toString("base64url");
  return payload + "." + sign(payload);
}
function readSession(req) {
  try {
    const [payload, signature] = cookieValue(req).split(".");
    if (!payload || !signature) return null;
    const expected = Buffer.from(sign(payload));
    const actual = Buffer.from(signature);
    if (expected.length !== actual.length || !crypto.timingSafeEqual(expected, actual)) return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data.email || data.exp < Math.floor(Date.now() / 1000)) return null;
    return { email: data.email };
  } catch { return null; }
}
function encrypt(record) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", secret(), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(record), "utf8"), cipher.final()]);
  return JSON.stringify({ v: 1, iv: iv.toString("base64url"), tag: cipher.getAuthTag().toString("base64url"), data: encrypted.toString("base64url") });
}
function decrypt(value) {
  const box = JSON.parse(value);
  if (box.v !== 1) throw new Error("Unsupported member record.");
  const decipher = crypto.createDecipheriv("aes-256-gcm", secret(), Buffer.from(box.iv, "base64url"));
  decipher.setAuthTag(Buffer.from(box.tag, "base64url"));
  return JSON.parse(Buffer.concat([decipher.update(Buffer.from(box.data, "base64url")), decipher.final()]).toString("utf8"));
}
function recordPath(email) {
  return "members/" + crypto.createHash("sha256").update(email).digest("hex") + ".json";
}
async function getRecord(email) {
  const pathname = recordPath(email);
  const { blobs } = await list({ prefix: pathname });
  const blob = blobs.find(item => item.pathname === pathname);
  if (!blob) return null;
  const response = await fetch(blob.url, { cache: "no-store" });
  if (!response.ok) throw new Error("Member record could not be read.");
  return decrypt(await response.text());
}
async function saveRecord(email, record) {
  await put(recordPath(email), encrypt(record), {
    access: "public",
    contentType: "application/json",
    allowOverwrite: true,
    addRandomSuffix: false
  });
}
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Vary", "Cookie");
  if (req.method === "GET") {
    const member = readSession(req);
    return res.status(200).json({ authenticated: !!member, email: member?.email || null });
  }
  if (req.method === "DELETE") {
    clearCookie(res);
    return res.status(200).json({ ok: true });
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method not allowed." });
  }
  try {
    const mode = req.body?.mode === "register" ? "register" : "login";
    const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) {
      return res.status(400).json({ error: "Email address sirrii galchi." });
    }
    if (password.length < 8 || password.length > 128) {
      return res.status(400).json({ error: "Password characters 8 hanga 128 ta'uu qaba." });
    }
    const existing = await getRecord(email);
    if (mode === "register") {
      if (existing) return res.status(409).json({ error: "Email kanaan account duraan jira. Maaloo seeni." });
      const salt = crypto.randomBytes(16);
      const hash = await pbkdf2(password, salt, ITERATIONS, 32, "sha256");
      await saveRecord(email, {
        email,
        salt: salt.toString("base64url"),
        passwordHash: hash.toString("base64url"),
        iterations: ITERATIONS,
        createdAt: new Date().toISOString()
      });
    } else {
      if (!existing) return res.status(401).json({ error: "Email ykn password sirrii miti." });
      const salt = Buffer.from(existing.salt, "base64url");
      const expected = Buffer.from(existing.passwordHash, "base64url");
      const actual = await pbkdf2(password, salt, existing.iterations || ITERATIONS, expected.length, "sha256");
      if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) {
        return res.status(401).json({ error: "Email ykn password sirrii miti." });
      }
    }
    setCookie(res, makeSession(email));
    return res.status(200).json({ ok: true, email, mode });
  } catch (error) {
    console.error("GMN member auth:", error?.message || error);
    return res.status(503).json({ error: "Member account service yeroo ammaa hin qophoofne. Adminiin storage configuration haa mirkaneessu." });
  }
}
