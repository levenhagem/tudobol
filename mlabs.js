(() => {
  const ui = (k) => document.getElementById("ml" + k),
    dialog = ui("Dialog"),
    profile = ui("Profile"),
    status = ui("Status"),
    mode = ui("Mode"),
    send = ui("Send");
  const picks = { tiktok: ui("PickTikTok"), instagram: ui("PickInstagram") },
    fields = { tiktok: ui("TikTok"), instagram: ui("Instagram") };
  let active = false,
    loading = false,
    channels = {},
    selected = new Set(),
    generation = 0;
  const api = async (body, signal) => {
    const r = await fetch("/api/mlabs", {
      cache: "no-store",
      signal: signal || AbortSignal.timeout(60000),
      ...(body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    });
    const j = await r.json();
    if (!r.ok) {
      if (r.status === 401) ui("Login").hidden = false;
      throw Error(j.error || "Falha na conexão com a mLabs.");
    }
    return j;
  };
  function sync() {
    const account = !ui("Account").hidden;
    const media = window.getTudioMediaState();
    for (const [key, pick] of Object.entries(picks)) {
      const on = selected.has(key);
      pick.disabled = active || loading || !channels[key];
      pick.setAttribute("aria-pressed", String(on));
      pick.replaceChildren(key === "tiktok" ? "TikTok" : "Instagram");
      const name = document.createElement("span");
      name.textContent =
        channels[key]?.name || (loading ? "Consultando…" : "Não conectado");
      pick.append(name);
      fields[key].closest("label").hidden = !on;
      fields[key].disabled = active || !on;
    }
    ui("Networks").hidden = !account;
    ui("InstagramPhotoRow").hidden =
      !selected.has("instagram") || !media.photo || media.video;
    ui("ModeRow").hidden = !selected.size;
    ui("AutoNote").hidden = !selected.size || mode.value !== "auto";
    ui("DateRow").hidden = !selected.size || mode.value !== "scheduled";
    for (const k of [
      "Exit",
      "Refresh",
      "Profile",
      "Date",
      "Mode",
      "InstagramPhoto",
    ])
      ui(k).disabled = active || loading;
    send.hidden = !account;
    send.disabled = active || loading || !selected.size;
    send.textContent =
      mode.value === "auto"
        ? "Publicar automaticamente"
        : mode.value === "scheduled"
          ? "Confirmar agendamento"
          : "Salvar rascunho";
  }
  async function load(id) {
    if (active) return;
    const run = ++generation;
    loading = true;
    channels = {};
    selected.clear();
    status.textContent = "Consultando a mLabs…";
    sync();
    try {
      if (!id) {
        const { authenticated } = await api();
        if (run !== generation) return;
        ui("Login").hidden = authenticated;
        ui("Account").hidden = !authenticated;
        if (!authenticated) {
          status.textContent = "";
          return;
        }
        const { profiles } = await api({ action: "profiles" });
        if (run !== generation) return;
        profile.replaceChildren(
          ...profiles.map((p) => new Option(p.name, p.id)),
        );
        if (!profiles.length) {
          status.textContent =
            "Conecte o TikTok ou Instagram na mLabs e atualize as redes.";
          return;
        }
        id = profile.value;
      }
      const result = await api({ action: "channels", profileId: id });
      if (run !== generation) return;
      for (const c of result.channels) {
        const key = c.key.startsWith("instagram") ? "instagram" : "tiktok";
        channels[key] = {
          name: c.name,
          key: key === "instagram" ? "instagram" : c.key,
        };
      }
      if (channels[profile.dataset.primary])
        selected.add(profile.dataset.primary);
      status.textContent = selected.size
        ? "Confira a legenda e o destino."
        : "Selecione uma rede conectada ou atualize as conexões na mLabs.";
    } catch (e) {
      if (run === generation) status.textContent = e.message;
    } finally {
      if (run === generation) {
        loading = false;
        sync();
      }
    }
  }
  ui("Open").onclick = () => {
    dialog.showModal();
    if (active) return;
    const title = (
      document.getElementById("memeCaption")?.value ||
      document.getElementById("publicationCaption")?.value ||
      ""
    )
      .replace(/\*\*/g, "")
      .trim();
    const t = fields.tiktok;
    if (t.dataset.title !== title) {
      t.value = [title, t.defaultValue].filter(Boolean).join("\n\n");
      t.dataset.title = title;
    }
    load();
  };
  ui("Close").onclick = () => dialog.close();
  ui("Exit").onclick = async () => {
    try {
      await api({ action: "logout" });
      await load();
    } catch (e) {
      status.textContent = e.message;
    }
  };
  ui("Refresh").onclick = () => load();
  profile.onchange = () => load(profile.value);
  mode.onchange = sync;
  window.addEventListener("focus", () => {
    if (dialog.open && !ui("Login").hidden && !loading) load();
  });
  window.addEventListener("editor-release", () => {
    for (const field of Object.values(fields)) {
      field.value = field.defaultValue;
      delete field.dataset.title;
    }
  });
  for (const [k, p] of Object.entries(picks))
    p.onclick = () => {
      if (selected.has(k)) selected.delete(k);
      else selected.add(k);
      sync();
    };
  async function upload(blob, kind, targets) {
    status.textContent = "Preparando arquivo na mLabs…";
    const u = await api({
      action: "prepare",
      size: blob.size,
      kind,
      channels: targets,
    });
    status.textContent =
      "Enviando " + (blob.size / 1e6).toFixed(1) + " MB à mLabs…";
    let failed = false;
    try {
      const res = await fetch(u.url, {
        method: u.method,
        headers: u.headers,
        body: blob,
        credentials: "omit",
        redirect: "error",
        referrerPolicy: "no-referrer",
        signal: AbortSignal.timeout(240000),
      });
      failed = !res.ok;
    } catch {
      failed = true;
    }
    const start = Date.now(),
      limit = 90000;
    let state = "Consultando a mLabs";
    const report = () => {
      status.textContent =
        state +
        " · " +
        Math.min(90, Math.floor((Date.now() - start) / 1000)) +
        " s de 90 s";
    };
    report();
    const timer = setInterval(report, 1000);
    try {
      while (Date.now() - start < limit) {
        const left = Math.max(1, limit - (Date.now() - start));
        const result = await api(
          { action: "check", uploadId: u.uploadId },
          AbortSignal.timeout(left),
        );
        const phase = result.state || result.status;
        if (phase === "completed") {
          const id = result.media?.[kind + "Id"];
          if (!id) throw Error("A mLabs não retornou a mídia processada.");
          return id;
        }
        if (phase === "failed" || phase === "expired")
          throw Error(result.message || "A mLabs recusou o arquivo.");
        if (phase === "indeterminate")
          throw Error(
            "A mLabs não confirmou a conclusão. Confira a mídia antes de reenviar.",
          );
        state = {
          pending: "Aguardando recebimento",
          receiving: "Recebendo arquivo",
          processing: "Processando na mLabs",
        }[phase];
        if (!state)
          throw Error(
            "Resposta inesperada da mLabs. Confira a mídia antes de reenviar.",
          );
        if (failed && phase === "pending" && Date.now() - start > 9000)
          throw Error("A mLabs não confirmou o recebimento do arquivo.");
        report();
        await new Promise((r) =>
          setTimeout(
            r,
            Math.max(0, Math.min(2000, limit - Date.now() + start)),
          ),
        );
      }
    } catch (e) {
      if (e.name !== "TimeoutError") throw e;
    } finally {
      clearInterval(timer);
    }
    throw Error(
      "A mLabs não confirmou esta mídia em 90 s. Confira a conta antes de reenviar.",
    );
  }
  send.onclick = async () => {
    if (active || busy || !selected.size) return;
    const automatic = mode.value === "auto",
      scheduled = mode.value === "scheduled",
      dueAt = scheduled ? ui("Date").value + "-03:00" : undefined;
    if (scheduled && !(Date.parse(dueAt) > Date.now())) {
      status.textContent = "Escolha uma data futura.";
      return;
    }
    const media = window.getTudioMediaState(),
      photo = !media.video && media.photo;
    if (!photo && v.readyState < 2) {
      status.textContent = "Importe uma foto ou vídeo primeiro.";
      return;
    }
    const image = photo && ui("InstagramPhoto").value === "image";
    const jobs = [...selected].map((k) => ({
      k,
      kind: k === "instagram" && image ? "image" : "video",
      channel:
        k === "instagram" && !image ? "instagram_reels" : channels[k].key,
      label:
        (k === "instagram" ? "Instagram" : "TikTok") + " · " + channels[k].name,
      caption: fields[k].value,
      mode: mode.value,
      dueAt,
      profileId: profile.value,
      requestId: crypto.randomUUID(),
    }));
    if (
      !confirm(
        (automatic
          ? "Confirmar publicação automática 2 minutos após o processamento"
          : scheduled
            ? "Agendar em " + ui("Date").value.replace("T", " ") + " (Brasília)"
            : "Salvar como rascunho") +
          " na mLabs?\n" +
          jobs.map((j) => j.label).join("\n"),
      )
    )
      return;
    active = true;
    sync();
    dialog.close();
    const results = [];
    async function processBlob(blob, kind) {
      const group = jobs.filter((j) => j.kind === kind);
      status.textContent = "Enviando à mLabs…";
      if (!dialog.open) dialog.showModal();
      const mediaId = await upload(
        blob,
        kind,
        group.map((j) => j.channel),
      );
      for (const job of group) {
        status.textContent =
          (automatic || scheduled ? "Agendando" : "Salvando rascunho") +
          " · " +
          job.label +
          "…";
        const line = document.createElement("p");
        results.push(line);
        try {
          const result = await api({ ...job, action: "post", mediaId });
          selected.delete(job.k);
          const time = result.scheduledAt
            ? new Date(result.scheduledAt).toLocaleString("pt-BR", {
                timeZone: "America/Sao_Paulo",
                day: "2-digit",
                month: "2-digit",
                hour: "2-digit",
                minute: "2-digit",
                second: "2-digit",
              })
            : "";
          const actual = String(result.status || "").toLowerCase();
          const outcome =
            actual === "published"
              ? "Publicado"
              : actual === "draft"
                ? automatic || scheduled
                  ? "Salvo apenas como rascunho. Confira na mLabs."
                  : "Rascunho salvo"
                : actual === "pending_approval"
                  ? "Aguardando aprovação"
                  : actual === "failed"
                    ? "Falha na publicação"
                    : time
                      ? "Agendado para " + time + " (Brasília)"
                      : scheduled || automatic
                        ? "Agendamento aceito"
                        : "Rascunho salvo";
          line.textContent = job.label + " · " + outcome;
          if (result.url?.startsWith("https://")) {
            const a = document.createElement("a");
            a.href = result.url;
            a.target = "_blank";
            a.rel = "noopener noreferrer";
            a.style.color = "#c6ff00";
            a.textContent = "Ver agendamento na mLabs";
            line.append(" ", a);
          }
          for (const warning of result.warnings || [])
            line.append(" · " + warning);
        } catch (e) {
          line.textContent = job.label + " · " + e.message;
        }
      }
    }
    try {
      if (jobs.some((j) => j.kind === "image"))
        await processBlob(await window.snapshotMemeJPEG(), "image");
      if (jobs.some((j) => j.kind === "video")) {
        dialog.close();
        await (photo ? window.renderStaticMP4 : window.renderMemeMP4)(
          (blob) =>
            processBlob(blob, "video").catch((e) => results.push(e.message)),
          photo && !image ? 17 : undefined,
        );
      }
    } catch (e) {
      results.push(e.message);
    } finally {
      active = false;
      sync();
      status.replaceChildren(
        ...(results.length ? results : ["Renderização não concluída."]),
      );
      if (!dialog.open) dialog.showModal();
    }
  };
})();
