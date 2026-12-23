import { list, put, del } from "@vercel/blob";
import { randomUUID } from "node:crypto";
import { requireAdmin } from "../lib/admin-auth.js";

export const config = { api: { bodyParser: { sizeLimit: "1mb" } } };

async function readPosts() {
  const { blobs } = await list({ prefix: "posts/" });
  const files = blobs.filter(b => b.pathname.endsWith(".json"));
  const records = await Promise.all(files.map(async blob => {
    try {
      const response = await fetch(blob.url, { cache: "no-store" });
      if (!response.ok) return null;
      return await response.json();
    } catch { return null; }
  }));
  return records.filter(Boolean).sort((a,b) => new Date(b.createdAt) - new Date(a.createdAt));
}

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  try {
    if (req.method === "GET") {
      const posts = await readPosts();
      return res.status(200).json({ posts });
    }
    const admin = requireAdmin(req, res);
    if (!admin) return;
    if (req.method === "POST" || req.method === "PUT") {
      const { id, title, description, category, mediaUrl, mediaType, content } = req.body || {};
      if (typeof title !== "string" || !title.trim() || title.length > 180) return res.status(400).json({ error: "Mata-duree postii galchi (max 180)." });
      if (typeof description !== "string" || description.length > 1500) return res.status(400).json({ error: "Ibsa postii dheeraa dha." });
      const postId = req.method === "PUT" ? String(id || "") : randomUUID();
      if (!/^[a-f0-9-]{20,40}$/i.test(postId)) return res.status(400).json({ error: "Post ID sirrii miti." });
      const current = req.method === "PUT" ? (await readPosts()).find(p => p.id === postId) : null;
      if (req.method === "PUT" && !current) return res.status(404).json({ error: "Post hin argamne." });
      const post = {
        id: postId,
        title: title.trim(),
        description: description.trim(),
        content: typeof content === "string" ? content.slice(0, 12000) : "",
        category: typeof category === "string" ? category.slice(0, 60) : "News & Updates",
        mediaUrl: typeof mediaUrl === "string" && /^https:\/\//i.test(mediaUrl) ? mediaUrl : (current?.mediaUrl || ""),
        mediaType: typeof mediaType === "string" ? mediaType.slice(0, 30) : (current?.mediaType || ""),
        createdAt: current?.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        author: admin.email
      };
      const blob = await put(`posts/${postId}.json`, JSON.stringify(post), { access: "public", contentType: "application/json", allowOverwrite: true, addRandomSuffix: false });
      return res.status(200).json({ ok: true, post: { ...post, recordUrl: blob.url } });
    }
    if (req.method === "DELETE") {
      const id = String(req.body?.id || "");
      if (!/^[a-f0-9-]{20,40}$/i.test(id)) return res.status(400).json({ error: "Post ID sirrii miti." });
      const current = (await readPosts()).find(p => p.id === id);
      if (!current) return res.status(404).json({ error: "Post hin argamne." });
      const { blobs } = await list({ prefix: `posts/${id}.json` });
      await Promise.all(blobs.map(b => del(b.url)));
      return res.status(200).json({ ok: true });
    }
    res.setHeader("Allow", "GET, POST, PUT, DELETE");
    return res.status(405).json({ error: "Method not allowed." });
  } catch (error) {
    console.error("GMN posts API:", error?.message || error);
    return res.status(500).json({ error: "Post kuusuu irratti rakkoon uumame. Irra deebi'ii yaali." });
  }
}
