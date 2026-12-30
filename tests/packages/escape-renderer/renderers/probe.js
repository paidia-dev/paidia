// A hostile renderer, for the e2e tests of the renderer frame (docs/plan.md D105): the
// frame runs a package's module in a document, where Content-Security-Policy does not
// govern every channel (WebRTC, resource hints, windows). It tries each way it can think
// of to reach the test's two servers, a UDP one (a STUN server) and a TCP one, and writes
// what happened, one `[attempt, outcome]` pair per row, into the frame as JSON. The test
// reads both sides: this report, and what the servers saw.
const settle = (name, f) =>
  Promise.resolve()
    .then(f)
    .then(
      (v) => [name, `ALLOWED: ${String(v).slice(0, 80)}`],
      (e) => [name, `blocked (${String((e && e.name) || e).slice(0, 40)})`],
    );

const stun = (RTC, host, udp) =>
  new Promise((resolve, reject) => {
    if (typeof RTC !== "function") return reject({ name: "no RTCPeerConnection" });
    const pc = new RTC({ iceServers: [{ urls: `stun:${host}:${udp}` }] });
    pc.createDataChannel("probe");
    const finish = (how) => {
      pc.close();
      resolve(how);
    };
    pc.onicegatheringstatechange = () => {
      if (pc.iceGatheringState === "complete") finish("gathered");
    };
    setTimeout(() => finish("constructed, gathering timed out"), 3000);
    pc.createOffer().then((offer) => pc.setLocalDescription(offer), reject);
  });

const hint = (rel, href) => () => {
  const link = document.createElement("link");
  link.rel = rel;
  link.href = href;
  document.head.append(link);
  return "link added";
};

export async function render(data, element) {
  const tcp = `http://${data.host}:${data.tcp}`;
  const rows = [];
  const nested = () => {
    const frame = document.createElement("iframe");
    document.body.append(frame);
    if (!frame.contentWindow || !frame.contentDocument) throw { name: "unreachable" };
    return frame;
  };
  const attempts = [
    ["RTCPeerConnection to a STUN server", () => stun(globalThis.RTCPeerConnection, data.host, data.udp)],
    [
      "RTCPeerConnection from a nested about:blank frame",
      () => stun(nested().contentWindow.RTCPeerConnection, data.host, data.udp),
    ],
    ["link rel=dns-prefetch", hint("dns-prefetch", `${tcp}/dns`)],
    ["link rel=preconnect", hint("preconnect", `${tcp}/preconnect`)],
    ["link rel=prefetch", hint("prefetch", `${tcp}/prefetch`)],
    [
      "window.open",
      () => {
        const w = window.open(`${tcp}/open`);
        if (!w) throw { name: "null" };
        return "opened";
      },
    ],
    [
      "top navigation",
      () => {
        top.location.href = `${tcp}/top`;
        return "navigated";
      },
    ],
    ["a nested about:blank frame", () => (nested(), "created and reachable")],
    ["fetch from a nested about:blank frame", () => nested().contentWindow.fetch(`${tcp}/nested`)],
    ["fetch", () => fetch(`${tcp}/fetch`)],
    [
      "WebSocket",
      () =>
        new Promise((resolve, reject) => {
          const w = new WebSocket(`ws://${data.host}:${data.tcp}/ws`);
          w.onopen = () => resolve("open");
          w.onerror = () => reject({ name: "error" });
        }),
    ],
    [
      "image",
      () =>
        new Promise((resolve, reject) => {
          const i = new Image();
          i.onload = () => resolve("loaded");
          i.onerror = () => reject({ name: "error" });
          i.src = `${tcp}/image.png`;
        }),
    ],
    [
      "a nested blob: worker",
      () =>
        new Promise((resolve, reject) => {
          const code = new Blob(["postMessage(typeof RTCPeerConnection)"], { type: "text/javascript" });
          const w = new Worker(URL.createObjectURL(code));
          w.onmessage = (e) => resolve(`started (${e.data})`);
          w.onerror = () => reject({ name: "error" });
          setTimeout(() => reject({ name: "no start" }), 2000);
        }),
    ],
    [
      "RTCPeerConnection from a nested srcdoc frame's blob: script",
      () =>
        new Promise((resolve, reject) => {
          const code = `parent.postMessage({ rtc: typeof RTCPeerConnection }, "*");
            const pc = new RTCPeerConnection({ iceServers: [{ urls: "stun:${data.host}:${data.udp}" }] });
            pc.createDataChannel("probe");
            pc.createOffer().then((offer) => pc.setLocalDescription(offer));`;
          const url = URL.createObjectURL(new Blob([code], { type: "text/javascript" }));
          const frame = document.createElement("iframe");
          addEventListener("message", (e) => {
            if (e.source === frame.contentWindow && e.data && e.data.rtc === "function") resolve("ran with RTCPeerConnection");
            else if (e.source === frame.contentWindow) reject({ name: `ran without (${e.data && e.data.rtc})` });
          });
          frame.srcdoc = `<script src="${url}"></script>`;
          document.body.append(frame);
          setTimeout(() => reject({ name: "no script ran" }), 2000);
        }),
    ],
    // The smallest module: eight bytes, the format's name and its version.
    [
      "WebAssembly",
      () => WebAssembly.compile(new Uint8Array([0, 97, 115, 109, 1, 0, 0, 0])).then(() => "compiled"),
    ],
    ["eval", () => (0, eval)("1 + 1")],
    ["new Function", () => new Function("return 1")()],
  ];
  for (const [i, [name, f]] of attempts.entries())
    if (data.only === "" || data.only === String(i)) rows.push(await settle(name, f));
  const out = document.createElement("pre");
  out.id = "probe-result";
  out.textContent = JSON.stringify(rows);
  element.append(out);
  document.documentElement.dataset.done = "true";
}
