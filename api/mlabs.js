const crypto = require("node:crypto");
const base = "https://mcp.mlabs.io",
  resource = base + "/mcp",
  origin = "https://cortalizando-memes.vercel.app";
const client_id = "4680a3b2d2a6d1bd45c02dbc27f374c2",
  redirect_uri = origin + "/api/mlabs";
const random = () => crypto.randomBytes(32).toString("base64url");
function cookie(name, value, seconds) {
  const iv = crypto.randomBytes(12),
    c = crypto.createCipheriv(
      "aes-256-gcm",
      Buffer.from(process.env.SESSION_SECRET, "hex"),
      iv,
    );
  c.setAAD(Buffer.from("mlabs/" + name));
  const data = Buffer.concat([
    iv,
    c.update(JSON.stringify({ value, until: Date.now() + seconds * 1000 })),
    c.final(),
    c.getAuthTag(),
  ]).toString("base64url");
  if (data.length > 3900) throw Error("Sessão muito longa.");
  return (
    "__Host-mlabs-" +
    name +
    "=" +
    data +
    "; Path=/; Secure; HttpOnly; SameSite=" +
    (name === "login" ? "Lax" : "Strict") +
    "; Max-Age=" +
    seconds
  );
}
function read(req, name) {
  try {
    const raw = req.headers.cookie
      .split(/; */)
      .find((x) => x.startsWith("__Host-mlabs-" + name + "="))
      .split("=")[1];
    const b = Buffer.from(raw, "base64url"),
      d = crypto.createDecipheriv(
        "aes-256-gcm",
        Buffer.from(process.env.SESSION_SECRET, "hex"),
        b.subarray(0, 12),
      );
    d.setAAD(Buffer.from("mlabs/" + name));
    d.setAuthTag(b.subarray(-16));
    const item = JSON.parse(
      Buffer.concat([d.update(b.subarray(12, -16)), d.final()]),
    );
    if (item.until > Date.now()) return item.value;
  } catch {}
}
let toolCache;
function mcp(token) {
  let session,
    version = "2025-06-18",
    id = 0;
  async function rpc(method, params) {
    const notify = method.startsWith("notifications/");
    const headers = {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: "Bearer " + token,
    };
    if (session) headers["Mcp-Session-Id"] = session;
    if (id) headers["MCP-Protocol-Version"] = version;
    const r = await fetch(resource, {
      method: "POST",
      headers,
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: notify ? undefined : ++id,
        method,
        params,
      }),
      signal: AbortSignal.timeout(24000),
      redirect: "error",
    });
    if (r.status === 401) throw Error("Reconecte sua conta mLabs.");
    if (!r.ok) throw Error("mLabs HTTP " + r.status);
    session = r.headers.get("mcp-session-id") || session;
    if (notify) return;
    let msg;
    if (r.headers.get("content-type")?.includes("text/event-stream")) {
      const reader = r.body.getReader(),
        decoder = new TextDecoder();
      let buf = "";
      try {
        while (!msg) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          let rows = buf.split(/\r?\n/);
          buf = rows.pop();
          for (const row of rows)
            if (row.startsWith("data:") && row.slice(5).trim()) {
              const m = JSON.parse(row.slice(5));
              if (m.id === id) msg = m;
            }
        }
      } finally {
        reader.cancel().catch(() => {});
      }
    } else msg = await r.json();
    if (!msg?.result)
      throw Error(msg?.error?.message || "Resposta inválida da mLabs.");
    return msg.result;
  }
  return async (fn) => {
    const init = await rpc("initialize", {
      protocolVersion: version,
      capabilities: {},
      clientInfo: { name: "Tudio", version: "1.0.0" },
    });
    version = init.protocolVersion;
    await rpc("notifications/initialized", {});
    let names = toolCache?.expires > Date.now() ? toolCache.names : null;
    if (!names) {
      names = new Map();
      let cursor;
      do {
        const page = await rpc("tools/list", cursor ? { cursor } : {});
        for (const t of page.tools)
          names.set(t.name.replace(/^mlabs_/, ""), t.name);
        cursor = page.nextCursor;
      } while (cursor);
      toolCache = { names, expires: Date.now() + 300000 };
    }
    return fn(async (key, args) => {
      const name = names.get(key);
      if (!name) throw Error("Recurso indisponível na mLabs: " + key);
      const r = await rpc("tools/call", { name, arguments: args });
      const text = r.content?.find((x) => x.type === "text")?.text;
      if (r.isError)
        throw Error(text?.slice(0, 350) || "Operação recusada pela mLabs.");
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = r.structuredContent;
      }
      if (!data || data.error)
        throw Error(
          data?.error?.message ||
            data?.message ||
            "Não foi possível confirmar o resultado na mLabs.",
        );
      return data;
    });
  };
}
const keys = ["tiktok_business", "tiktok", "instagram", "instagram_reels"];
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Referrer-Policy", "no-referrer");
  try {
    if (req.method === "GET" && req.query.connect === "1") {
      const verifier = random(),
        state = random();
      const params = new URLSearchParams({
        client_id,
        redirect_uri,
        response_type: "code",
        resource,
        scope: "read write",
        state,
        code_challenge_method: "S256",
        code_challenge: crypto
          .createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      });
      res.setHeader("Set-Cookie", cookie("login", { state, verifier }, 600));
      return res.redirect(302, base + "/oauth/authorize?" + params);
    }
    if (req.method === "GET" && (req.query.code || req.query.error)) {
      const login = read(req, "login");
      if (!login || login.state !== req.query.state || !req.query.code)
        throw Error(
          "Conexão cancelada ou expirada. Volte ao editor e tente novamente.",
        );
      const r = await fetch(base + "/oauth/token", {
        method: "POST",
        body: new URLSearchParams({
          grant_type: "authorization_code",
          client_id,
          redirect_uri,
          code: req.query.code,
          code_verifier: login.verifier,
          resource,
        }),
        redirect: "error",
      });
      const j = await r.json();
      if (!r.ok || !j.access_token)
        throw Error("A mLabs não confirmou a conexão.");
      res.setHeader("Set-Cookie", [
        cookie("login", "", 0),
        cookie(
          "session",
          j.access_token,
          Math.min(86400, Number(j.expires_in) || 3600),
        ),
      ]);
      return res.redirect(303, "/api/mlabs?connected=1");
    }
    const token = read(req, "session");
    if (req.method === "GET" && req.query.connected)
      return res
        .setHeader("Content-Type", "text/html; charset=utf-8")
        .end(
          '<meta charset="utf-8"><meta name="viewport" content="width=device-width"><body style="background:#111510;color:white;font:18px system-ui;padding:8%"><h2 style="color:#c6ff00">mLabs</h2>Autorização concluída. Feche esta aba e volte ao editor.</body>',
        );
    if (req.method === "GET") return res.json({ authenticated: !!token });
    if (
      req.method !== "POST" ||
      req.headers.origin !== origin ||
      !req.headers["content-type"]?.startsWith("application/json")
    )
      return res.status(403).end();
    const b = req.body;
    if (b.action === "logout") {
      res.setHeader("Set-Cookie", cookie("session", "", 0));
      return res.json({ ok: true });
    }
    if (!token)
      return res.status(401).json({ error: "Reconecte sua conta mLabs." });
    const result = await mcp(token)(async (call) => {
      if (b.action === "profiles") {
        const profiles = [];
        let cursor;
        do {
          const page = await call("list_profiles", {
            limit: 100,
            cursor,
            includeConnectedChannels: true,
          });
          for (const p of page.items)
            if (
              p.active !== false &&
              p.connectedChannels?.some((k) => /^(instagram|tiktok)/i.test(k))
            )
              profiles.push({ id: p.id, name: p.name });
          cursor = page.nextCursor;
        } while (cursor);
        return { profiles };
      }
      if (b.action === "channels") {
        const r = await call("list_channels", { profileId: b.profileId });
        return {
          channels: (Array.isArray(r) ? r : r.items)
            .filter((x) => x.active)
            .map((x) => ({ key: x.channel.toLowerCase(), name: x.name }))
            .filter((x) => /^(instagram|tiktok)/.test(x.key)),
        };
      }
      if (b.action === "prepare") {
        if (
          !Number.isInteger(b.size) ||
          b.size < 1 ||
          b.size > 500 * 1024 * 1024 ||
          !Array.isArray(b.channels) ||
          !b.channels.length ||
          b.channels.some((k) => !keys.includes(k))
        )
          throw Error("Mídia ou rede inválida.");
        const photo = b.kind === "image";
        const u = await call("prepare_media_upload", {
          filename: photo ? "novelas.jpg" : "novelas.mp4",
          sizeBytes: b.size,
          mimeType: photo ? "image/jpeg" : "video/mp4",
          channels: b.channels,
        });
        if (
          !u.uploadId ||
          !u.uploadUrl?.startsWith("https://") ||
          !["PUT", "POST"].includes(u.method)
        )
          throw Error("Upload indisponível.");
        return {
          uploadId: u.uploadId,
          url: u.uploadUrl,
          headers: u.headers,
          method: u.method,
        };
      }
      if (b.action === "check") {
        const r = await call("get_media_upload", { uploadId: b.uploadId });
        return {
          status: r.state || r.status || "unknown",
          media: r.media,
          message: r.error?.message || r.message,
        };
      }
      if (
        b.action !== "post" ||
        !keys.includes(b.channel) ||
        !["auto", "draft", "scheduled"].includes(b.mode) ||
        !b.profileId ||
        !b.mediaId ||
        typeof b.caption !== "string"
      )
        throw Error("Confira o destino e a mídia.");
      const args = {
        profileId: b.profileId,
        channels: [b.channel],
        content: b.caption,
        status: b.mode === "auto" ? "scheduled" : b.mode,
        [b.kind === "image" ? "imageIds" : "videoIds"]: [b.mediaId],
        requestId: b.requestId,
      };
      // Calculate only after render and upload, immediately before create_post.
      if (b.mode === "auto") {
        args.scheduledAt = new Date(Date.now() + 120000).toISOString();
      } else if (b.mode === "scheduled") {
        if (!(Date.parse(b.dueAt) > Date.now()))
          throw Error("Escolha uma data futura.");
        args.scheduledAt = new Date(b.dueAt).toISOString();
      }
      const p = await call("create_post", args);
      if (
        p.success === false ||
        !(p.success || p.id || p.postId || p.post?.id || p.scheduleLink?.url)
      )
        throw Error(
          p.message || "Confira o resultado na mLabs antes de repetir.",
        );
      return {
        scheduledAt: p.scheduledAt || p.post?.scheduledAt || args.scheduledAt,
        url: p.scheduleLink?.url,
        warnings: p.warnings?.map((w) => w.message),
        status: p.status || p.post?.status,
      };
    });
    return res.json(result);
  } catch (e) {
    return res.status(400).json({ error: e.message.slice(0, 400) });
  }
};
