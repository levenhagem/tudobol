const { session } = require("./auth");
const crypto = require("node:crypto");

const base = "https://uploads.buffer.com/uploads";
const sign = (s) =>
  crypto
    .createHmac("sha256", process.env.SESSION_SECRET)
    .update("buffer:" + s)
    .digest("hex");
function seal(s) {
  return Buffer.from(s).toString("base64url") + "." + sign(s);
}
function unseal(t) {
  const [a, b] = String(t || "").split(".");
  const s = Buffer.from(a || "", "base64url").toString();
  if (!b || b !== sign(s)) throw Error("Upload inválido");
  return s;
}
const b64 = (s) => Buffer.from(s).toString("base64");
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (
    req.method !== "POST" ||
    req.headers.origin !== "https://" + req.headers.host ||
    !session(req)
  )
    return res.status(403).json({ error: "Entre no editor novamente." });
  const isMeme = req.body?.editor === "memes";
  const org = process.env.BUFFER_ORG,
    channels = {
      tiktok: isMeme ? null : process.env.CORTALIZANDO_TIKTOK,
      instagram: isMeme ? process.env.MEMES_INSTAGRAM : null,
    };
  if (!org || !["memes", "cortalizando"].includes(req.body?.editor))
    return res.status(400).json({ error: "Configure o Buffer deste editor." });
  const key = session(req);
  if (!key) return res.status(503).json({ error: "Buffer não configurado" });
  const headers = { Authorization: "Bearer " + key, "Tus-Resumable": "1.0.0" };
  try {
    const b =
      typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
    if (b.action === "start") {
      if (!Number.isSafeInteger(b.size) || b.size < 1 || b.size > 1073741824)
        throw Error("Tamanho inválido");
      const r = await fetch(base, {
        method: "POST",
        headers: {
          ...headers,
          "Upload-Length": String(b.size),
          "Upload-Metadata":
            "filename " +
            b64(b.kind === "image" ? "editor.jpg" : "editor.mp4") +
            ",organizationId " +
            b64(org),
        },
        redirect: "error",
      });
      if (r.status !== 201)
        throw Error(
          "Buffer upload: HTTP " +
            r.status +
            " " +
            (await r.text()).slice(0, 300),
        );
      const u = new URL(r.headers.get("location"), base);
      if (
        u.origin !== "https://uploads.buffer.com" ||
        !u.pathname.startsWith("/uploads/")
      )
        throw Error("Destino inválido");
      return res.json({ token: seal(u.href) });
    }
    if (b.action === "chunk") {
      const u = unseal(b.token);
      if (
        !Number.isSafeInteger(b.offset) ||
        b.offset < 0 ||
        typeof b.data !== "string" ||
        b.data.length > 3000000
      )
        throw Error("Parte inválida");
      const data = Buffer.from(b.data, "base64");
      const r = await fetch(u, {
        method: "PATCH",
        headers: {
          ...headers,
          "Content-Type": "application/offset+octet-stream",
          "Upload-Offset": String(b.offset),
        },
        body: data,
        redirect: "error",
      });
      if (r.status === 204)
        return res.json({ offset: Number(r.headers.get("upload-offset")) });
      if (r.status === 200) {
        const asset = await r.json();
        if (asset.status !== "ready" || !asset.id)
          throw Error("Vídeo não está pronto");
        return res.json({ asset: seal(asset.id) });
      }
      throw Error(
        "Buffer upload: HTTP " +
          r.status +
          " " +
          (await r.text()).slice(0, 300),
      );
    }
    if (b.action === "publish") {
      const id = unseal(b.asset);
      if (
        !/^[a-f0-9]{24}$/i.test(id) ||
        b.channel !== (isMeme ? "instagram" : "tiktok") ||
        !channels[b.channel] ||
        typeof b.caption !== "string" ||
        b.caption.length > 2200
      )
        throw Error("Publicação inválida");
      if (!["now", "schedule", "draft"].includes(b.mode))
        throw Error("Modo inválido");
      const input = {
        channelId: channels[b.channel],
        text: b.caption,
        assets: [b.kind === "image" ? { image: { id } } : { video: { id } }],
        schedulingType: "automatic",
        mode: b.mode === "now" ? "shareNow" : "customScheduled",
        needsApproval: false,
      };
      if (b.mode === "draft") {
        if (b.channel !== "tiktok") throw Error("Rascunho reservado ao TikTok");
        input.saveToDraft = true;
        input.mode = "addToQueue";
      }
      if (b.mode === "schedule") {
        if (
          !Number.isFinite(Date.parse(b.dueAt)) ||
          Date.parse(b.dueAt) <= Date.now()
        )
          throw Error("Escolha uma data futura");
        input.dueAt = new Date(b.dueAt).toISOString();
      }
      if (b.kind === "image" && b.channel !== "instagram")
        throw Error("Imagem disponível apenas para Instagram");
      if (b.channel === "instagram")
        input.metadata = {
          instagram: {
            type: b.kind === "image" ? "post" : "reel",
            shouldShareToFeed: true,
          },
        };
      const r = await fetch("https://api.buffer.com", {
        method: "POST",
        headers: {
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          query:
            "mutation($input: CreatePostInput!){createPost(input:$input){... on PostActionSuccess{post{id}} ... on MutationError{message}}}",
          variables: { input },
        }),
      });
      const j = await r.json(),
        p = j.data?.createPost;
      if (!r.ok || !p?.post?.id)
        throw Error(
          p?.message || j.errors?.[0]?.message || "Buffer HTTP " + r.status,
        );
      return res.json({ id: p.post.id });
    }
    throw Error("Operação inválida");
  } catch (e) {
    return res.status(400).json({ error: String(e.message).slice(0, 500) });
  }
};
