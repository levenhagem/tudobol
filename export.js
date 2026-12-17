// Decode independently of playback so a slow preview cannot skip output frames.
window.encodeFrames = async function (clips, total) {
  const fps = window.novelaFps?.() || 0;
  const M = await import("/mediabunny.min.mjs");
  const input = new M.Input({
    source: new M.BlobSource(await (await fetch(v.currentSrc)).blob()),
    formats: M.ALL_FORMATS,
  });
  let output;
  window.encodingFrames = true;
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
    let bitrate = 32000000;
    if (window.novelaBitrate) {
      const stats = await track.computePacketStats(90).catch(() => null);
      bitrate = window.novelaBitrate(fps || stats?.averagePacketRate || 30);
    }
    const video = new M.CanvasSource(c, {
      codec: "avc",
      bitrate,
      keyFrameInterval: 2,
    });
    output.addVideoTrack(video);
    // One output clock across all edits. AAC frames are indivisible: changing
    // packet.duration cannot shorten the PCM a decoder actually emits.
    const rate = audio && (await audio.getSampleRate());
    const volume = num("volume");
    const copy = audio && volume === 1 && (await audio.getCodec()) === "aac";
    const packets = copy && new M.EncodedPacketSink(audio);
    const meta = copy && { decoderConfig: await audio.getDecoderConfig() };
    const sound = copy
      ? new M.EncodedAudioPacketSource("aac")
      : audio && new M.AudioBufferSource({ codec: "aac", bitrate: 256000 });
    const samples = audio && !copy && new M.AudioBufferSink(audio);
    let cursor = 0;
    // Measure the normal packet length (also handles HE-AAC). The first
    // and last packets may be trimmed by the source container.
    let frameSize = 1024;
    if (copy) {
      const sizes = [];
      for await (const packet of packets.packets()) {
        if (packet.duration > 0) sizes.push(Math.round(packet.duration * rate));
        if (sizes.length >= 5 || packet.timestamp > 1) break;
      }
      if (sizes.length) {
        const median = sizes.sort((a, b) => a - b)[
          Math.floor(sizes.length / 2)
        ];
        const common = [512, 960, 1024, 1920, 2048];
        frameSize = common.find((n) => Math.abs(n - median) <= 2) || 1024;
      }
    }
    async function silence(until, channels) {
      while (cursor < until && !abort) {
        const length = Math.min(until - cursor, rate);
        await sound.add(
          new AudioBuffer({
            length,
            numberOfChannels: channels,
            sampleRate: rate,
          }),
        );
        cursor += length;
      }
    }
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
        // Use a single output clock across cuts. The original path keeps VFR timestamps.
        if (fps) {
          const until = offset + t - start + dur;
          const limit = Math.max(1, Math.round(total * fps));
          while (count < limit && count / fps < until - 1e-6) {
            if (abort) return;
            const time = count / fps;
            window.exportTime = clip.start + Math.max(0, time - offset);
            window.exportFrame = frame.canvas;
            draw();
            await video.add(time, count + 1 === limit ? total - time : 1 / fps);
            count++;
            $("progress").value = count / limit;
          }
          continue;
        }
        window.exportTime = t - origin;
        window.exportFrame = frame.canvas;
        draw();
        await video.add(offset + (t - start), dur);
        count++;
        $("progress").value = (offset + t - start) / total;
      }
      if (copy) {
        // Select the original packet nearest each output frame boundary.
        // Keep the residual across cuts instead of rounding every clip.
        const stop = Math.round((offset + end - start) * rate);
        const first = await packets.getPacket(
          Math.max(0, start - frameSize / rate),
        );
        for await (const packet of packets.packets(first || undefined)) {
          if (abort) return;
          if (packet.timestamp >= end || cursor >= stop) break;
          if (
            clip !== clips[clips.length - 1] &&
            cursor + frameSize / 2 >= stop
          )
            break;
          const desired = Math.round(
            (offset + packet.timestamp - start) * rate,
          );
          if (desired < cursor - frameSize / 2) continue;
          // Respect a track that really starts later, including after a gap.
          if (desired > cursor + frameSize / 2) cursor = desired;
          if (cursor >= stop) break;
          await sound.add(
            packet.clone({
              timestamp: cursor / rate,
              duration:
                Math.min(frameSize, Math.round(total * rate) - cursor) / rate,
            }),
            meta,
          );
          cursor += frameSize;
        }
      } else if (sound) {
        const stop = Math.round((offset + end - start) * rate);
        for await (const { buffer, timestamp } of samples.buffers(start, end)) {
          if (abort) return;
          const position = Math.round((offset + timestamp - start) * rate);
          const lo = Math.max(0, cursor - position);
          const hi = Math.min(buffer.length, stop - position);
          if (hi <= lo) continue;
          await silence(position, buffer.numberOfChannels);
          const cut = new AudioBuffer({
            length: hi - lo,
            numberOfChannels: buffer.numberOfChannels,
            sampleRate: rate,
          });
          for (let i = 0; i < buffer.numberOfChannels; i++) {
            const data = cut.getChannelData(i);
            data.set(buffer.getChannelData(i).subarray(lo, hi));
            if (volume !== 1)
              for (let j = 0; j < data.length; j++) data[j] *= volume;
          }
          await sound.add(cut);
          cursor += cut.length;
        }
        await silence(stop, await audio.getNumberOfChannels());
      }
      offset += end - start;
    }
    if (!count) throw Error("Nenhum quadro decodificado");
    await output.finalize();
    $("progress").value = 1;
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    window.encodingFrames = false;
    window.exportTime = window.exportFrame = null;
    input.dispose();
    if (output?.state === "started") await output.cancel();
  }
};
