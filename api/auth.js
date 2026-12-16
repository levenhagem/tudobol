const crypto = require("node:crypto");
const cookie = "__Host-buffer-session";
const options = "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=";
const lifetime = 86400;
function secret() {
  return Buffer.from(process.env.SESSION_SECRET, "hex");
}
function encrypt(token) {
  const nonce = crypto.randomBytes(12),
    cipher = crypto.createCipheriv("aes-256-gcm", secret(), nonce);
  const body = Buffer.concat([
    cipher.update(JSON.stringify({ token, exp: Date.now() + 1000 * lifetime })),
    cipher.final(),
  ]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]).toString(
    "base64url",
  );
}
function session(req) {
  try {
    const data = Buffer.from(
      (req.headers.cookie || "")
        .split(/; */)
        .find((x) => x.startsWith(cookie + "="))
        .slice(cookie.length + 1),
      "base64url",
    );
    const dec = crypto.createDecipheriv(
      "aes-256-gcm",
      secret(),
      data.subarray(0, 12),
    );
    dec.setAuthTag(data.subarray(12, 28));
    const info = JSON.parse(
      Buffer.concat([dec.update(data.subarray(28)), dec.final()]).toString(),
    );
    return info.exp > Date.now() ? info.token : null;
  } catch {
    return null;
  }
}
module.exports = async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("Referrer-Policy", "same-origin");
  res.setHeader(
    "Content-Security-Policy",
    "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
  );
  const page = (body, status = 200) =>
    res
      .status(status)
      .setHeader("Content-Type", "text/html; charset=utf-8")
      .end(
        `<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Conectar Buffer</title><style>body{background:#111511;color:white;font:16px/1.5 system-ui;margin:12vh auto;padding:20px;max-width:440px}a{color:#c6ff00}input,button{font:inherit;border:0;border-radius:10px;padding:12px;width:100%;box-sizing:border-box;margin:10px auto}button{background:#c6ff00;font-weight:700;cursor:pointer}</style><h1>Buffer</h1>${body}</html>`,
      );
  if (req.method === "GET") {
    if (!req.query.connect) return res.json({ authenticated: !!session(req) });
    const editor = req.query.connect === "memes" ? "memes" : "cortalizando";
    return page(
      `<p>${editor === "memes" ? "Instagram · @confissoespensantes" : "TikTok · @novelaplayyy"}</p><p>Abra <a href="https://publish.buffer.com/settings/api" target="_blank" rel="noopener noreferrer">Configurações de API do Buffer</a> e crie uma chave com acesso aos canais, mídias e publicações. Cole a chave abaixo. A sessão criptografada vale por 24 horas neste navegador.</p><form action="/api/auth" method="post"><input type="hidden" name="editor" value="${editor}"><label>Chave de API do Buffer<input type="password" name="key" autocomplete="off" required maxlength="1024"></label><button>Conectar</button></form>`,
    );
  }
  if (
    req.method !== "POST" ||
    req.headers.origin !== "https://" + req.headers.host
  )
    return page("<p>Não foi possível confirmar a origem. Reabra a conexão pelo editor e tente novamente.</p>", 403);
  const b =
    typeof req.body === "string"
      ? Object.fromEntries(new URLSearchParams(req.body))
      : req.body || {};
  if (b.logout) {
    res.setHeader("Set-Cookie", cookie + "=" + options + 0);
    return res.json({ authenticated: false });
  }
  const key = typeof b.key === "string" ? b.key.trim() : "";
  const channel =
    b.editor === "memes"
      ? process.env.MEMES_INSTAGRAM
      : process.env.CORTALIZANDO_TIKTOK;
  try {
    if (!key || key.length > 1024 || !channel || !process.env.SESSION_SECRET)
      throw Error();
    const r = await fetch("https://api.buffer.com", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        query:
          "query GetChannels($organizationId: OrganizationId!) { channels(input: { organizationId: $organizationId }) { id } }",
        variables: { organizationId: process.env.BUFFER_ORG },
      }),
      redirect: "error",
      signal: AbortSignal.timeout(12000),
    });
    if (
      !r.ok ||
      !(await r.json()).data?.channels?.some((c) => c.id === channel)
    )
      throw Error();
    res.setHeader(
      "Set-Cookie",
      cookie + "=" + encrypt(key) + options + lifetime,
    );
    return page(
      "<p>Conta conectada. Feche esta aba e volte ao editor para continuar.</p>",
    );
  } catch {
    return page(
      "<p>Não foi possível validar a chave e o canal. Verifique as permissões no Buffer e volte para tentar novamente.</p>",
      401,
    );
  }
};
module.exports.session = session;
