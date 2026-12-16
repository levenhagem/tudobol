// Decode independently of playback so a slow preview cannot skip output frames.
window.encodeFrames = async function (clips, total) {
  const M = await import("/mediabunny.min.mjs");
  const input = new M.Input({
    source: new M.BlobSource(await (await fetch(v.currentSrc)).blob()),
    formats: M.ALL_FORMATS,
  });
  let output;
  try {
    const track = await input.getPrimaryVideoTrack(),
      audio = await input.getPrimaryAudioTrack();
    const origin = Math.max(0, await input.getFirstTimestamp());
    const frames = new M.CanvasSink(track, { poolSize: 2 });
    const target = new M.BufferTarget();
    output = new M.Output({
      target,
      format: new M.Mp4OutputFormat({ fastStart: "in-memory" }),
    });
    const video = new M.CanvasSource(c, {
      codec: "avc",
      bitrate: 32000000,
      keyFrameInterval: 2,
    });
    output.addVideoTrack(video);
    const copy =
      audio && num("volume") === 1 && (await audio.getCodec()) === "aac";
    const packets = copy && new M.EncodedPacketSink(audio);
    const meta = copy && { decoderConfig: await audio.getDecoderConfig() };
    const sound = copy
      ? new M.EncodedAudioPacketSource("aac")
      : audio && new M.AudioBufferSource({ codec: "aac", bitrate: 256000 });
    const samples = audio && new M.AudioBufferSink(audio);
    if (sound) output.addAudioTrack(sound);
    await document.fonts.ready;
    await output.start();
    let offset = 0,
      count = 0;
    say("Exportando quadro a quadro…");
    for (const clip of clips) {
      const start = clip.start + origin,
        end = clip.end + origin;
      for await (const frame of frames.canvases(start, end)) {
        if (abort) return;
        const t = Math.max(start, frame.timestamp),
          dur = Math.min(end, frame.timestamp + frame.duration) - t;
        if (dur <= 0) continue;
        window.exportTime = t - origin;
        window.exportFrame = frame.canvas;
        draw();
        await video.add(offset + (t - start), dur);
        count++;
        $("progress").value = (offset + t - start) / total;
      }
      if (copy) {
        const first = await packets.getPacket(start);
        for await (const packet of packets.packets(first || undefined)) {
          if (abort) return;
          if (packet.timestamp >= end) break;
          if (packet.timestamp < start - 1e-6) continue;
          await sound.add(
            packet.clone({
              timestamp: offset + Math.max(0, packet.timestamp - start),
              duration: Math.min(packet.duration, end - packet.timestamp),
            }),
            meta,
          );
        }
      } else if (sound) {
        for await (const { buffer, timestamp } of samples.buffers(start, end)) {
          if (abort) return;
          const rate = buffer.sampleRate,
            lo = Math.max(0, Math.round((start - timestamp) * rate)),
            hi = Math.min(buffer.length, Math.round((end - timestamp) * rate));
          if (hi <= lo) continue;
          const cut = new AudioBuffer({
            length: hi - lo,
            numberOfChannels: buffer.numberOfChannels,
            sampleRate: rate,
          });
          for (let i = 0; i < buffer.numberOfChannels; i++) {
            const data = cut.getChannelData(i);
            data.set(buffer.getChannelData(i).subarray(lo, hi));
            const volume = num("volume");
            if (volume !== 1)
              for (let j = 0; j < data.length; j++) data[j] *= volume;
          }
          await sound.add(cut);
        }
      }
      offset += end - start;
    }
    if (!count) throw Error("Nenhum quadro decodificado");
    await output.finalize();
    $("progress").value = 1;
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    window.exportTime = window.exportFrame = null;
    input.dispose();
    if (output?.state === "started") await output.cancel();
  }
};
