const crypto = require("node:crypto");
const equal = (a, b) =>
  crypto.timingSafeEqual(
    crypto.createHash("sha256").update(String(a)).digest(),
    crypto.createHash("sha256").update(String(b)).digest(),
  );
const sign = (s, key) =>
  crypto.createHmac("sha256", key).update(s).digest("hex");
function authorized(req) {
  const key = process.env.EDITOR_PASSWORD;
  if (!key) return false;
  const token =
    (req.headers.cookie || "").match(/(?:^|;\s*)editor_session=([^;]+)/)?.[1] ||
    "";
  const [exp, nonce, sig] = token.split(".");
  return (
    !!sig &&
    Number(exp) > Date.now() &&
    equal(sig, sign(exp + "." + nonce, key))
  );
}
module.exports = async function (req, res) {
  res.setHeader("Cache-Control", "no-store");
  const key = process.env.EDITOR_PASSWORD;
  if (!key) return res.status(503).json({ error: "Login não configurado" });
  if (req.method === "GET")
    return res.status(200).json({ authenticated: authorized(req) });
  if (req.method !== "POST") return res.status(405).end();
  if (req.headers.origin !== "https://" + req.headers.host)
    return res.status(403).end();
  const body =
    typeof req.body === "string" ? JSON.parse(req.body) : req.body || {};
  if (body.logout) {
    res.setHeader(
      "Set-Cookie",
      "editor_session=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0",
    );
    return res.status(200).json({ authenticated: false });
  }
  if (
    !equal(body.username, process.env.EDITOR_USER || "editor") ||
    !equal(body.password, key)
  ) {
    await new Promise((r) => setTimeout(r, 700));
    return res.status(401).json({ error: "Credenciais inválidas" });
  }
  const payload =
    Date.now() + 86400000 + "." + crypto.randomBytes(24).toString("hex");
  res.setHeader(
    "Set-Cookie",
    "editor_session=" +
      payload +
      "." +
      sign(payload, key) +
      "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=86400",
  );
  return res.status(200).json({ authenticated: true });
};
module.exports.authorized = authorized;
