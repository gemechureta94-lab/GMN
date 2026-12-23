import { put } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { requireAdmin } from "../lib/admin-auth.js";

export const config = { api: { bodyParser: { sizeLimit: "4mb" } } };

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return res.status(405).json({ error: "Method not allowed." });
  }
  const admin = requireAdmin(req, res);
  if (!admin) return;
  try {
    const { fileName, mimeType, data } = req.body || {};
    if (typeof data !== "string" || !/^data:(image\/(jpeg|png|webp|gif)|video\/mp4);base64,/.test(data)) {
      return res.status(400).json({ error: "Suuraa JPG/PNG/WEBP/GIF ykn video MP4 qofa fudhanna." });
    }
    const base64 = data.split(",")[1] || "";
    const buffer = Buffer.from(base64, "base64");
    if (!buffer.length || buffer.length > 2.8 * 1024 * 1024) return res.status(413).json({ error: "Faayilli 2.8 MB ol ta'uu hin qabu." });
    const ext = ({ "image/jpeg":"jpg", "image/png":"png", "image/webp":"webp", "image/gif":"gif", "video/mp4":"mp4" })[mimeType];
    if (!ext) return res.status(400).json({ error: "File type hin deeggaramu." });
    const blob = await put(`media/${randomUUID()}.${ext}`, buffer, { access: "public", contentType: mimeType, addRandomSuffix: false });
    return res.status(200).json({ ok: true, url: blob.url, contentType: mimeType, fileName: String(fileName || "").slice(0, 160) });
  } catch (error) {
    console.error("GMN media upload:", error?.message || error);
    return res.status(500).json({ error: "Media upload hin milkoofne." });
  }
}
