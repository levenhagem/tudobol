const el = (id) => document.getElementById(id);
(async () => {
  const key = location.hash.slice(1),
    post = (await chrome.storage.session.get(key))[key] || {};
  el("url").value =
    (await chrome.storage.local.get("origin")).origin ||
    "https://tudobol-git-cortalizando-memes-gatitattk-7957.vercel.app";
  el("source").value = post.source || "";
  el("caption").value = post.caption || "";
  for (const url of post.media || [])
    el("media").add(new Option(url.slice(0, 90), url));
})();
el("send").onclick = async () => {
  let cleanup;
  const status = el("status");
  el("send").disabled = true;
  try {
    const url = new URL(el("url").value),
      media = el("media").value;
    if (
      url.protocol !== "https:" &&
      !["localhost", "127.0.0.1"].includes(url.hostname)
    )
      throw Error("Use HTTPS.");
    const origins = [url, ...(media ? [new URL(media)] : [])].map(
      (u) => u.protocol + "//" + u.hostname + "/*",
    );
    if (!(await chrome.permissions.request({ origins: [...new Set(origins)] })))
      throw Error("Acesso ao destino ou à mídia recusado.");
    await chrome.storage.local.set({ origin: url.origin });
    let files = [...el("files").files];
    if (media) {
      const response = await fetch(media);
      if (!response.ok)
        throw Error("Mídia indisponível. Selecione o arquivo local.");
      files = [await response.blob()];
    }
    if (
      !files.length ||
      files.some((f) => !/^(video|image)\//.test(f.type)) ||
      files.filter((f) => f.type.startsWith("video/")).length > 1
    )
      throw Error("Escolha imagens ou um vídeo compatível.");
    const path = "/" + el("dest").value + "/",
      target = url.origin + path;
    const lastId=(await chrome.storage.session.get(target))[target];
    let tab;
    if(lastId && el('reuse').checked){
      const old=await chrome.tabs.get(lastId).catch(()=>null);
      if(old?.url===target)tab=old;
    }
    tab ||= await chrome.tabs.create({url:target,active:false});
    const run = async (func, ...args) => {
      const info = await chrome.tabs.get(tab.id);
      if (info.url !== target)
        throw Error("Abra o editor, entre na Vercel e tente novamente.");
      const [r] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        world: "MAIN",
        func,
        args,
      });
      return r.result;
    };
    status.value = "Abrindo editor…";
    for (let i = 0; i < 120; i++) {
      await new Promise((r) => setTimeout(r, 250));
      if ((await chrome.tabs.get(tab.id)).status === "complete") break;
    }
    if (
      !(await run(() => {
        window.tudioInbox = [];
        return typeof window.replaceTudioFiles === "function";
      }))
    )
      throw Error("Editor incompatível.");
    cleanup=()=>run(()=>{delete window.tudioInbox});
    for (const f of files) {
      await run((type) => {
        tudioInbox.push({ type, parts: [] });
      }, f.type);
      for (let n = 0; n < f.size; n += 1048576) {
        const chunk = await new Promise((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(r.result.split(",")[1]);
          r.onerror = reject;
          r.readAsDataURL(f.slice(n, n + 1048576));
        });
        await run((data) => {
          tudioInbox
            .at(-1)
            .parts.push(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)));
        }, chunk);
        status.value =
          "Enviando " +
          Math.min(100, Math.round(((n + 1048576) * 100) / f.size)) +
          "%";
      }
    }
    const result = await run(
      async (caption, source) => {
        try {
          await window.replaceTudioFiles(
            tudioInbox.map(({ parts, type }) => new Blob(parts, { type })),
          );
          window.setTudioCaption(caption);
          document.getElementById("postLink").value = source;
          return "ok";
        } catch (e) {
          return e.message;
        } finally {
          delete window.tudioInbox;
        }
      },
      el("caption").value,
      el("source").value,
    );
    if (result !== "ok") throw Error(result || "Falha na importação.");
    cleanup=null;
    el("files").value="";
    await chrome.storage.session.set({[target]:tab.id});
    status.value = "Enviado.";
    await chrome.tabs.update(tab.id, { active: true });
  } catch (e) {
    status.value = e.message;
  } finally {
    if(cleanup)await cleanup().catch(()=>{});
    el("send").disabled = false;
  }
};
