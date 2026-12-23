import crypto from "node:crypto";
import { createSession, setSessionCookie, clearSessionCookie, getAdmin } from "../lib/admin-auth.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  if (req.method === "GET") {
    const admin = getAdmin(req);
    return res.status(200).json({ authenticated: !!admin, email: admin?.email || null });
  }
  if (req.method === "DELETE") {
    clearSessionCookie(res);
    return res.status(200).json({ ok: true });
  }
  if (req.method !== "POST") {
    res.setHeader("Allow", "GET, POST, DELETE");
    return res.status(405).json({ error: "Method not allowed." });
  }
  const { email, password } = req.body || {};
  if (!process.env.ADMIN_EMAIL || !process.env.ADMIN_PASSWORD || !process.env.ADMIN_SESSION_SECRET) {
    return res.status(503).json({ error: "Admin environment variables hin qindaa'inne." });
  }
  const emailOk = typeof email === "string" && email.trim().toLowerCase() === process.env.ADMIN_EMAIL.toLowerCase();
  const supplied = Buffer.from(typeof password === "string" ? password : "");
  const expected = Buffer.from(process.env.ADMIN_PASSWORD);
  const passwordOk = supplied.length === expected.length && crypto.timingSafeEqual(supplied, expected);
  if (!emailOk || !passwordOk) return res.status(401).json({ error: "Email ykn password sirrii miti." });
  setSessionCookie(res, createSession(process.env.ADMIN_EMAIL));
  return res.status(200).json({ ok: true, email: process.env.ADMIN_EMAIL });
}
