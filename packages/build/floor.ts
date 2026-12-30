/**
 * What is newer than the oldest browsers that `docs/browsers.md` names (docs/plan.md D247), of the features
 * that web-features (webstatus.dev, read 2026-12-26) gives a later date than the floor's or none. JavaScript's
 * own library is held by `lib` in `tsconfig.json`. `floor.test.ts` holds the sources to `NEWER`; run this file
 * when the floor moves, or when the browsers have something new:
 *
 *   node packages/build/floor.ts     names what neither list has, and fails if there is one
 */

/** Every browser of the core set has what is below it: 30 months before the release. */
export const FLOOR = "2024-06-26";

export interface Newer {
  /** The id in web-features. */
  id: string;
  /** Since when each browser has it; absent: one lacks it. */
  since?: string;
  use: RegExp;
  /** The files that do without it where it is missing. */
  asks?: string[];
}

/** What a page could use. A file that may use one is named with it: it asks whether the browser has it, or looks a little plainer without. */
export const NEWER: readonly Newer[] = [
  { id: "promise-try", since: "2025-01-07", use: /Promise\.try\(/ },
  { id: "regexp-escape", since: "2025-05-01", use: /RegExp\.escape\(/ },
  {
    id: "uint8array-base64-hex",
    since: "2025-09-05",
    use: /\.(?:toBase64|setFromBase64|toHex)\(|Uint8Array\.from(?:Base64|Hex)\(/,
  },
  { id: "float16array", since: "2025-04-04", use: /Float16Array/ },
  {
    id: "iterator-methods",
    since: "2025-03-31",
    use: /Iterator\.from\(|\.(?:values|keys|entries)\(\)\s*\.(?:map|filter|take|drop|flatMap|toArray|some|every|find|reduce|forEach)\(/,
  },
  { id: "json-raw", since: "2025-03-31", use: /JSON\.(?:rawJSON|isRawJSON)/ },
  { id: "getorinsert", since: "2026-02-14", use: /\.getOrInsert(?:Computed)?\(/ },
  {
    id: "explicit-resource-management",
    since: "2026-12-14",
    use: /^\s*(?:await )?using \w+ =|DisposableStack|Symbol\.(?:asyncDispose|dispose)/m,
    asks: ["core/facade.ts", "core/model/model.ts"],
  },
  { id: "temporal", since: "2026-12-14", use: /\bTemporal\./ },
  { id: "atomics-wait-async", since: "2025-11-11", use: /Atomics\.waitAsync/ },
  { id: "resizable-buffers", since: "2024-07-09", use: /maxByteLength|\.transferToFixedLength\(/ },
  {
    id: "intl-duration-format",
    since: "2025-03-04",
    use: /\bDurationFormat\b/,
    asks: ["core/i18n.ts"],
  },
  { id: "json-modules", since: "2025-04-29", use: /import\([^)]*with:/ },
  {
    id: "async-iterable-streams",
    since: "2026-09-14",
    use: /for await \([^)]*\.(?:body|stream\(\)|readable)\b/,
  },
  { id: "readablestream-from", use: /ReadableStream\.from\(/ },
  { id: "transferable-streams", use: /postMessage\([^)]*\b(?:readable|writable)\b/ },
  { id: "urlpattern", since: "2025-09-15", use: /\bURLPattern\b/ },
  {
    id: "highlight",
    since: "2026-03-24",
    use: /CSS\.highlights|::highlight\(/,
    asks: [
      "core/features/notes.lines.ts",
      "core/features/notes.css",
      "core/features/notes.editor.ts",
      "core/features/notes.button.css",
    ],
  },
  { id: "parse-html-unsafe", since: "2025-09-15", use: /setHTMLUnsafe|parseHTMLUnsafe/ },
  { id: "sanitizer", use: /\.setHTML\(|new Sanitizer/ },
  { id: "gethtml", since: "2024-09-16", use: /\.getHTML\(/ },
  { id: "composed-ranges", since: "2025-08-19", use: /getComposedRanges/ },
  { id: "document-caretpositionfrompoint", since: "2025-12-12", use: /caretPositionFromPoint/ },
  { id: "view-transitions", since: "2025-10-14", use: /startViewTransition/ },
  { id: "navigation", since: "2026-01-13", use: /(?:window|globalThis)\.navigation\b/ },
  { id: "closewatcher", since: "2026-12-14", use: /new CloseWatcher/ },
  { id: "requestclose", since: "2025-05-27", use: /\.requestClose\(/ },
  { id: "dialog-closedby", since: "2026-12-14", use: /\bclosedBy\b|closedby=/ },
  { id: "arianotify", since: "2026-09-14", use: /\.ariaNotify\(/ },
  { id: "move-before", use: /\.moveBefore\(/, asks: ["view/dom.ts"] },
  {
    id: "registered-custom-properties",
    since: "2024-07-09",
    use: /CSS\.registerProperty|^@property/m,
    asks: ["element/static.css"],
  },
  { id: "screen-wake-lock", since: "2025-03-31", use: /navigator\.wakeLock/ },
  { id: "share", use: /navigator\.share\(/, asks: ["core/controls/share-link.ts"] },
  { id: "requestidlecallback", use: /[^.?]\brequestIdleCallback\(/ },
  { id: "scheduler", use: /\bscheduler\.(?:postTask|yield)/ },
  { id: "contenteditable-plaintextonly", since: "2025-03-04", use: /plaintext-only/ },
  { id: "trusted-types", since: "2026-02-24", use: /[^?.\w]trustedTypes\.createPolicy/ },
  {
    id: "anchor-positioning",
    since: "2026-12-08",
    use: /\banchor-name:|position-area:|position-anchor:/,
    asks: ["view/playground.css", "core/features/notes.button.css"],
  },
  { id: "field-sizing", since: "2026-06-16", use: /field-sizing:/ },
  { id: "interpolate-size", use: /interpolate-size:|calc-size\(/ },
  {
    id: "relative-color",
    since: "2024-09-16",
    use: /\b(?:oklch|oklab|rgb|hsl|lch|lab|color)\(from /,
    // The tracks of a sound then have the colour of its one wave.
    asks: ["core/tokens-wave.ts"],
  },
  {
    id: "contrast-color",
    since: "2026-04-10",
    use: /contrast-color\(/,
    asks: [
      "core/features/notes.button.css",
      "core/tokens.ts",
      "element/static.css",
      "view/playground.css",
    ],
  },
  {
    id: "container-style-queries",
    since: "2026-05-19",
    use: /@container[^{]*style\(/,
    asks: ["element/static.css", "view/playground.css"],
  },
  { id: "open-pseudo", since: "2026-05-11", use: /:open\b/ },
  { id: "scope", since: "2026-03-24", use: /^\s*@scope/m },
  { id: "starting-style", since: "2024-08-06", use: /@starting-style/ },
  {
    id: "text-wrap",
    since: "2024-10-17",
    use: /text-wrap(?:-style)?:/,
    asks: ["core/editor.css", "element/static.css", "view/playground.css"],
  },
  {
    id: "scrollbar-width",
    since: "2024-12-11",
    use: /scrollbar-(?:width|gutter):/,
    asks: ["view/files-region.css"],
  },
  {
    id: "print-color-adjust",
    since: "2025-05-01",
    use: /[^-]print-color-adjust:/,
    asks: [
      "core/editor/markers.css",
      "core/features/notes.css",
      "core/features/marks.css",
      "element/static.css",
      "view/playground.css",
    ],
  },
  {
    id: "alt-text-generated-content",
    since: "2024-07-09",
    use: /\bcontent: "[^"]*" \/ /,
    asks: ["view/playground.css"],
  },
  { id: "attr", since: "2026-12-14", use: /\battr\([\w-]+ type\(/ },
  { id: "if", use: /:\s*if\(/ },
  {
    id: "popover",
    since: "2025-01-27",
    use: /[pP]opover(?:=|\b.*"(?:auto|manual)")|\.(?:show|hide|toggle)Popover|:popover-open/,
    asks: [
      "core/features/notes.button.ts",
      "view/dom.ts",
      "view/examples-menu.ts",
      "view/full-window.css",
      "view/full-window.ts",
    ],
  },
  { id: "scrollend", since: "2025-12-12", use: /scrollend/, asks: ["core/scrolls.ts"] },
  {
    id: "hidden-until-found",
    use: /until-found|beforematch/,
    asks: ["element/bring.ts", "element/tabs.ts"],
  },
  {
    id: "transition-behavior",
    since: "2024-08-06",
    use: /transition-behavior|allow-discrete/,
    asks: ["view/tokens.ts"],
  },
  {
    id: "content-visibility",
    since: "2025-09-15",
    use: /content-visibility/,
    asks: ["view/group.css"],
  },
  {
    id: "intl-locale-info",
    since: "2026-07-21",
    use: /[tT]extInfo|WeekInfo/,
    asks: ["core/i18n.ts"],
  },
  {
    id: "network-information",
    use: /\bsaveData\?|effectiveType/,
    asks: ["data/save-data.ts", "sandbox/autorun/page.ts"],
  },
  { id: "device-memory", use: /\bdeviceMemory\b/, asks: ["core/features/preload.ts"] },
  {
    id: "accent-color",
    use: /accent-color:/,
    asks: ["view/items/drawn-page.css", "view/items/slider-bar.css", "view/playground.css"],
  },
  { id: "atomics-pause", since: "2025-04-01", use: /Atomics\.pause/ },
  { id: "iterator-concat", since: "2026-03-24", use: /Iterator\.concat/ },
  { id: "iterator-zip-zipkeyed", since: "2026-12-14", use: /Iterator\.zip/ },
  { id: "math-sum-precise", since: "2026-04-10", use: /Math\.sumPrecise/ },
  { id: "is-error", use: /Error\.isError/ },
  { id: "readable-byte-streams", since: "2026-03-24", use: /type: "bytes"|mode: "byob"/ },
  { id: "fetch-priority", since: "2024-10-29", use: /fetch[pP]riority/ },
  { id: "getallrecords", since: "2026-12-14", use: /\.getAllRecords\(/ },
  { id: "import-defer", use: /import\.defer\(|import defer / },
  { id: "clipboard-supports", since: "2025-03-31", use: /ClipboardItem\.supports/ },
  { id: "show-picker-select", use: /\.showPicker\(/ },
  { id: "opaquerange", use: /createValueRange/ },
  { id: "observable", use: /new Observable\(/ },
  { id: "highlightsfrompoint", since: "2026-12-14", use: /highlightsFromPoint/ },
  { id: "css-typed-om", since: "2026-11-24", use: /computedStyleMap|attributeStyleMap/ },
  { id: "details-name", since: "2024-09-03", use: /<details name|\bdetails\.name\b/ },
  { id: "details-content", since: "2025-09-16", use: /::details-content/ },
  { id: "has-slotted", use: /:has-slotted/ },
  { id: "heading-selectors", use: /:heading\b/ },
  { id: "backdrop-filter", since: "2024-09-16", use: /backdrop-filter:/ },
  // `-webkit-line-clamp`, which each browser has.
  { id: "line-clamp", use: /line-clamp:/, asks: ["view/items/view-wave.css"] },
  { id: "scrollbar-color", since: "2025-12-12", use: /scrollbar-color:/ },
  { id: "sibling-count", since: "2026-08-18", use: /sibling-(?:count|index)\(/ },
  { id: "supports-at-rule", since: "2026-12-14", use: /at-rule\(@/ },
  {
    id: "scoped-custom-element-registries",
    since: "2026-10-27",
    use: /new CustomElementRegistry|customElementRegistry:/,
  },
  { id: "customizable-select", use: /base-select|::picker\(/ },
  {
    id: "scroll-driven-animations",
    since: "2026-10-27",
    use: /animation-timeline:|new (?:Scroll|View)Timeline/,
  },
  { id: "text-modules", since: "2026-12-14", use: /type: "text" \}/ },
];

/**
 * What web-features dates later too, and the test does not look for, by the reason. With `NEWER` it is every
 * such feature on the day the floor was counted, so that `node packages/build/floor.ts` can name a new one.
 */
export const LEFT: readonly { why: string; ids: readonly string[] }[] = (
  [
    [
      "An older browser has it but for a corner that nothing here needs, or that another way covers beside it.",
      `
    animations-css-animation-accessors autocapitalize autocorrect background-attachment
    background-clip-text beforeunload bigint-math box-decoration-break canvas-2d-alpha
    case-sensitive-attributes column-breaks column-wrap cookie-enabled counter-reset-reversed
    crisp-edges css-object-model-csspseudoelement cursor customized-built-in-elements datalist
    devicepixelratio display-animation display-contents display-ruby event-timing fetch-formdata
    fit-content-function font-synthesis-position fullscreen invoker-commands mathml-a mathml-full
    media-session media-source notifications offline-audio-context-incremental-rendering
    overflow-anchor overscroll-behavior page-setup page-visibility-state pointer-lock popover-hint
    resize savedata scroll-snap-events selection serializable-errors shared-workers smooth
    spelling-grammar-error stretch system-color-accentcolor text-decoration-selection text-justify
    text-size-adjust toggleevent-source top-level-await touch-events user-select
    web-animations-iterationcomposite wheel-events wheel-events-momentum widows-orphans
    writing-mode-svg-values`,
    ],
    [
      "A browser without it asks for no module again that another one imports: the page then says to load it again (`element/shell.ts`, `data/not-loaded.ts`).",
      `
    retriable-module-loading`,
    ],
    [
      "Taken out of the platform, or in every browser and not to be used.",
      `
    accessor-methods alternative-style-sheets arguments-callee clip color-adjust
    css-object-model-discouraged date-get-year-set-year date-to-gmt-string document-colors
    document-write escape-unescape execcommand external feature-policy functions-caller-arguments
    glyph-orientation-vertical html-wrapper-methods ime-mode import-assertions mediacontroller
    mutation-events overflow-overlay page-break-aliases portal private-network-access proto
    regexp-compile regexp-static-properties string-substr string-trim-leftright svg-discouraged
    table-discouraged text-decoration-line-blink unload webvr word-break-break-word xslt`,
    ],
    [
      "The site's own: its headers, its `<head>`, how it is installed, measured or paid for.",
      `
    active-view-transition ad-selection app-file-handlers app-launch-handler app-migration
    app-protocol-handlers app-share-targets app-shortcuts attribution-reporting autofill
    background-fetch background-sync badging beforeinstallprompt bfcache-blocking-reasons
    blocking-render clear-site-data compression-dictionary-transport connection-allowlists
    content-index controls-list cookie-store cookie-store-get-metadata
    cross-document-view-transitions declarative-webmcp device-bound-session-credentials
    digital-goods display-mode display-state document-isolation-policy document-modelcontext
    early-data fetch-metadata fetch-request-streams fetchlater gpc host-context
    html-processing-instructions html-streaming-setters http3 iframe-credentialless
    import-maps-multiple install link-parameters link-rel-dns-prefetch link-rel-expect
    link-rel-prefetch link-to manifest manifest-localization meta-application-title meta-text-scale
    meta-theme-color navigation-precommit-handlers navigation-source navigation-timing-confidence
    navigator-install non-cookie-storage-access page-lifecycle partitioned-cookies payment-handler
    payment-request periodic-background-sync permissions-policy ping private-click-measurement
    protected-audience registerprotocolhandler related-apps related-website-sets reporting
    reporting-coep-violations reporting-crashes reporting-crashes-storage reporting-csp-violations
    reporting-deprecation reporting-integrity-violations reporting-interventions
    reporting-permissions-policy-violations scroll-to-text-fragment secure-payment-confirmation
    service-workers-static-routes shared-storage shared-storage-locks
    signature-based-resource-integrity soft-navigations speculation-rules template-for topics
    url-cross-origin url-integrity url-referrer-policy view-transition-class
    view-transitions-element-scoped window-controls-overlay window-drag zstd`,
    ],
    [
      "A device, a drawing context or a service that a playground does not touch. A program that draws finds out what its canvas has.",
      `
    accelerometer ambient-light audio-session audio-video-tracks audiolistener
    audiolistener-setposition-setorientation barcode battery canvas-2d-color-management
    canvas-2d-desynchronized canvas-2d-willreadfrequently canvas-context-lost canvas-html
    capture-handle capture-stream-audio-video compute-pressure contact-picker container-timing
    device-posture device-queries digital-credentials document-picture-in-picture edit-context
    element-capture element-timing ext-disjoint-timer-query ext-float-blend ext-frag-depth
    ext-texture-compression-bptc ext-texture-compression-rgtc ext-texture-norm16 eyedropper
    fast-seek fedcm federated-credentials fencedframe file-system-access gamepad-haptics
    gamepad-touch gamepad-vr geolocation-element geolocation-element-initialpermissionstatus
    gyroscope html-media-capture idle-detection ink input-color input-color-alpha
    input-date-time-month input-date-time-week input-file-webkitdirectory insertable-streams
    interaction-contentful-paint is-input-pending js-modules-service-workers
    js-modules-shared-workers keyboard-lock keyboard-map khr-parallel-shader-compile
    languagedetector languagemodel largest-contentful-paint layout-instability loading-lazy-media
    local-fonts local-network-access long-animation-frames longtasks magnetometer
    managed-media-source measure-memory media-pseudos orientation-sensor ovr-multiview2
    password-credentials performancetiming picture-in-picture presentation-api profiler
    region-capture remote-playback request-video-frame-callback screen-capture
    screen-orientation-lock serial shared-workers-extended-lifetime speech-recognition
    speech-recognition-grammar storage-buckets summarizer switch-control translator ua-client-hints
    usermedia vibration video-dynamic-range viewport-segments virtual-keyboard
    virtual-pressure-sources virtual-sensors web-bluetooth web-midi web-nfc web-otp webauthn-signals
    webcodecs webdriver webdriver-bidi webgl-color-management webgl-compressed-texture-pvrtc
    webgl-compressed-texture-s3tc webgl-compressed-texture-s3tc-srgb webgl-desynchronized
    webgl-draw-buffers webgl-multi-draw webgl-sab webgl2-color-management webgl2-desynchronized
    webgpu webgpu-subgroups webhid webnn webrtc-diagnostic-logging webrtc-encoded-transform
    webtransport webusb webvtt-cue-alignment webvtt-regions webxr-anchors webxr-ar webxr-camera
    webxr-depth-sensing webxr-device webxr-dom-overlays webxr-gamepads webxr-hand-input
    webxr-hit-test webxr-layers webxr-lighting-estimation window-management
    window-management-resizing writingsuggestions`,
    ],
    [
      "A package's: its manifest names what a variant needs (`probes`).",
      `
    wasm-branch-hinting wasm-exnref-exceptions wasm-garbage-collection wasm-jspi wasm-memory64
    wasm-multi-memory wasm-simd-relaxed wasm-string-builtins wasm-tail-call-optimization
    wasm-typed-fun-refs wasm-wide-arithmetic`,
    ],
    [
      "A browser without it drops the declaration, or a text looks as it always did: a little plainer.",
      `
    abs-sign alignment-baseline alpha anchor-positioning-animations
    anchor-positioning-position-visibility-plurals anchor-positioning-transforms
    background-clip-border-area baseline-shift baseline-source border-shape calc-size caret-shape
    clipboard-custom-format clipboard-svg clipboard-unsanitized-formats clipboardchange
    color-contrast color-mix-variadic colrv1 column-pseudo container-anchor-position-queries
    container-name-queries container-scroll-state-queries context-fill-stroke corner corner-shape
    cross-fade css-modules custom-ellipses custom-media-queries dynamic-range-limit element
    field-content filter-function flexbox-flex-wrap-balance flow-start-flow-end
    focus-without-user-activation focusgroup font-family-math font-family-ui font-language-override
    font-metric-overrides font-palette-animation font-size-adjust font-variant-emoji
    font-variant-position font-width frame-sizing function gamut-mapping gap-decorations getboxquads
    grid-lanes hanging-punctuation heading-offset html-setters hyphenate-limit-chars
    hyphenate-limit-lines ident-function image-function initial-letter interactivity
    interest-invokers intersection-observer-v2 inverted-colors iterator-includes iterator-join
    jpegxl justify-self-block light-dark-image margin-trim marker mask-border mixin
    numeric-factory-functions object-view-box origin overflow-clip-margin overlay page-orientation
    page-selectors paint path-shape prefers-reduced-data prefers-reduced-transparency
    progress-function random-function random-item rcap rch reading-flow referencetarget resizable
    revert-rule rex rhythmic-sizing ric ruby-align ruby-overhang ruby-position scroll-axis-lock
    scroll-buttons scroll-initial-target scroll-into-view-container scroll-marker-targets
    scroll-markers scroll-promises scroll-snap-type-pair scroll-target-group
    scroll-triggered-animations scrollbar-gutter shape-function shapes-polygon-round
    show-picker-input sizes-auto speak speak-as style-query-range-syntax supports-named-feature
    symbols-function target-text target-within text-autospace text-box text-decoration-inset
    text-decoration-skip-ink-all text-decoration-skip-spaces text-decoration-spelling-grammar
    text-fit text-indent-each-line text-indent-hanging text-spacing-trim text-wrap-pretty
    time-relative-selectors transformstream-transformer-cancel white-space-trim with
    word-break-auto-phrase wrap-inside`,
    ],
  ] as const
).map(([why, ids]) => ({ why, ids: ids.trim().split(/\s+/) }));

/** A feature as webstatus.dev gives it. */
export interface Feature {
  feature_id: string;
  baseline?: { status?: string; low_date?: string };
}

/** Of `features`, those later than the floor that neither list has, and the ids of the lists that are none of them. */
export function unlisted(features: readonly Feature[]): { missing: string[]; gone: string[] } {
  const late = features
    .filter(({ baseline }) => !baseline?.low_date || baseline.low_date > FLOOR)
    .map(({ feature_id }) => feature_id);
  const listed = [...NEWER.map(({ id }) => id), ...LEFT.flatMap(({ ids }) => ids)];
  return {
    missing: late.filter((id) => !listed.includes(id)),
    gone: listed.filter((id) => !late.includes(id)),
  };
}

/** Every feature that is not in all browsers for 30 months yet. */
async function readFeatures(): Promise<Feature[]> {
  const features: Feature[] = [];
  for (let token: string | undefined = ""; token !== undefined; ) {
    const query = new URLSearchParams({ q: "-baseline_status:widely", page_size: "100" });
    if (token) query.set("page_token", token);
    const answer = await fetch(`https://api.webstatus.dev/v1/features?${query}`);
    if (!answer.ok) throw new Error(`webstatus.dev answered ${answer.status}`);
    const page = (await answer.json()) as {
      data: Feature[];
      metadata: { next_page_token?: string };
    };
    features.push(...page.data);
    token = page.metadata.next_page_token || undefined;
  }
  return features;
}

if (import.meta.main) {
  const { missing, gone } = unlisted(await readFeatures());
  if (missing.length > 0)
    console.error(`later than ${FLOOR}, and in neither list of floor.ts: ${missing.join(", ")}`);
  if (gone.length > 0) console.log(`in a list, and no longer later: ${gone.join(", ")}`);
  if (missing.length > 0) process.exitCode = 1;
}
