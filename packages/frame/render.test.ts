import { describe, expect, it } from "vitest";
import { closeWebRtc, HTML_RENDERER } from "./render.ts";

describe("the renderer frame's WebRTC (D105)", () => {
  it("removes every constructor a renderer could build a peer connection from", () => {
    const frame = {
      RTCPeerConnection: class {},
      webkitRTCPeerConnection: class {},
      mozRTCPeerConnection: class {},
      RTCDataChannel: class {},
      RTCIceTransport: class {},
      fetch: () => {},
    };
    closeWebRtc(frame as unknown as Window);
    expect(Object.keys(frame)).toEqual(["fetch"]);
  });

  it("survives a property it cannot remove", () => {
    const frame = {};
    Object.defineProperty(frame, "RTCPeerConnection", { value: class {}, configurable: false });
    expect(() => closeWebRtc(frame as unknown as Window)).not.toThrow();
  });

  it("drops <link> from HTML output before it is in the document", () => {
    expect(HTML_RENDERER).toContain('createElement("template")');
    expect(HTML_RENDERER).toContain('querySelectorAll("link, meta, base")');
    expect(HTML_RENDERER).not.toContain("element.innerHTML");
  });
});
