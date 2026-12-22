/**
 * CustomHyperlink – Editor.js inline tool
 * - Add / toggle links with a floating input
 * - Hover preview popover (favicon, site, title, description, image)
 * - Open / Edit / Unlink actions
 * - Prefetching + promise cache
 *
 * The hover logic lives in a shared controller that starts in the static
 * prepare() hook (editor init), so it works on the very first hover,
 * before the inline toolbar has ever been opened.
 *
 * Optional config:
 *   customHyperlink: {
 *     class: CustomHyperlink,
 *     config: {
 *       fetchPreview: async (url) => (await fetch(`/api/link-preview?url=${encodeURIComponent(url)}`)).json(),
 *       hoverDelay: 150,
 *       debug: false,
 *     },
 *   }
 */

const LINK_CLASS = "cdx-custom-link";
const PREVIEW_CACHE = new Map(); // url -> Promise
// red + underlined for every link inside the editor (pasted or added with the tool)
const LINK_STYLE_ID = "cdx-link-style";
function ensureLinkStyle() {
  if (document.getElementById(LINK_STYLE_ID)) return;
  const style = document.createElement("style");
  style.id = LINK_STYLE_ID;
  style.textContent = `
    .codex-editor .ce-block a[href] {
      color: #dc2626 !important;
      text-decoration: underline !important;
      text-underline-offset: 2px;
      cursor: pointer;
    }
    .codex-editor .ce-block a[href]:hover { color: #b91c1c !important; }
  `;
  document.head.appendChild(style);
}

async function defaultFetchPreview(url) {
  const res = await fetch(
    `https://api.microlink.io/?url=${encodeURIComponent(url)}` +
    `&screenshot=false&video=false&audio=false&iframe=false`
  );
  const json = await res.json();
  if (json.status !== "success") throw new Error(json.message || "Preview failed");
  const d = json.data;
  return {
    title: d.title,
    description: d.description,
    image: d.image?.url,
    logo: d.logo?.url,
    siteName: d.publisher,
  };
}

function normalizeUrl(raw) {
  let v = (raw || "").trim();
  if (!v) return null;
  if (!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = "https://" + v;
  try {
    const u = new URL(v);
    if (!["http:", "https:", "mailto:"].includes(u.protocol)) return null;
    return u.href;
  } catch {
    return null;
  }
}

/* ==================================================================== */
/* Shared hover-preview controller                                       */
/* ==================================================================== */

class LinkPreviewController {
  constructor(config = {}) {
    this.fetchPreview = config.fetchPreview || defaultFetchPreview;
    this.hoverDelay = config.hoverDelay ?? 150;
    this.debug = !!config.debug;

    this.popover = null;
    this.activeAnchor = null;
    this.showTimer = null;
    this.hideTimer = null;
    this.editing = false;
    this.token = 0;
    this.started = false;

    this.onOver = this.onOver.bind(this);
    this.onScroll = this.onScroll.bind(this);
  }

  log(...args) {
    if (this.debug) console.log("[CustomHyperlink]", ...args);
  }

  start() {
    if (this.started) return;
    this.started = true;
    ensureLinkStyle();                      // <-- add this line
    document.addEventListener("mouseover", this.onOver);
    window.addEventListener("scroll", this.onScroll, true);
    this.log("started");
  }

  stop() {
    if (!this.started) return;
    this.started = false;
    document.removeEventListener("mouseover", this.onOver);
    window.removeEventListener("scroll", this.onScroll, true);
    this.hidePopover(true);
  }

  /* ---------- prefetch / cache ---------- */

  prefetch(url) {
    if (!/^https?:/i.test(url)) return null;

    if (!PREVIEW_CACHE.has(url)) {
      this.log("fetching", url);
      const p = Promise.resolve()
        .then(() => this.fetchPreview(url))
        .then((data) => {
          this.log("loaded", url, data);
          if (data?.image) {
            const img = new Image();
            img.src = data.image;
          }
          return data;
        })
        .catch((err) => {
          this.log("failed", url, err);
          PREVIEW_CACHE.delete(url); // allow retry
          throw err;
        });
      p.catch(() => { }); // avoid unhandled-rejection noise
      PREVIEW_CACHE.set(url, p);
    }
    return PREVIEW_CACHE.get(url);
  }

  /* ---------- events ---------- */

  getEditorAnchor(target) {
    const el = target && target.nodeType === 1 ? target : target?.parentElement;
    const a = el?.closest?.("a[href]");     // any link, not only ones with our class
    if (!a || !a.closest(".codex-editor")) return null;
    if (a.closest(".ce-toolbar, .ce-inline-toolbar")) return null;
    return a;
  }

  onOver(e) {
    const anchor = this.getEditorAnchor(e.target);

    if (anchor) {
      clearTimeout(this.hideTimer);
      if (this.activeAnchor !== anchor) {
        this.prefetch(anchor.href);
        clearTimeout(this.showTimer);
        this.showTimer = setTimeout(() => this.showPopover(anchor), this.hoverDelay);
      }
      return;
    }

    if (this.popover && this.popover.contains(e.target)) {
      clearTimeout(this.hideTimer);
      return;
    }

    clearTimeout(this.showTimer);
    if (this.popover && !this.editing) {
      clearTimeout(this.hideTimer);
      this.hideTimer = setTimeout(() => this.hidePopover(), 250);
    }
  }

  onScroll() {
    if (this.popover && !this.editing && this.activeAnchor) {
      this.positionPopover(this.activeAnchor);
    }
  }

  /* ---------- popover ---------- */

  showPopover(anchor) {
    if (!anchor.isConnected) return;
    this.hidePopover(true);

    this.activeAnchor = anchor;
    const token = ++this.token;
    const url = anchor.href;

    const pop = document.createElement("div");
    Object.assign(pop.style, {
      position: "absolute",
      width: "300px",
      background: "#fff",
      border: "1px solid #e2e2e2",
      borderRadius: "8px",
      boxShadow: "0 4px 16px rgba(0,0,0,0.18)",
      zIndex: "10000",
      fontFamily: "inherit",
      fontSize: "13px",
      color: "#222",
      overflow: "hidden",
    });
    this.popover = pop;

    this.renderPreview(pop, anchor, null, true);
    document.body.appendChild(pop);
    this.positionPopover(anchor);

    const request = this.prefetch(url);
    if (!request) {
      this.renderPreview(pop, anchor, null, false);
      this.positionPopover(anchor);
      return;
    }

    request
      .then((data) => {
        if (token !== this.token || this.editing || !this.popover) return;
        this.renderPreview(pop, anchor, data, false);
        this.positionPopover(anchor);
      })
      .catch(() => {
        if (token !== this.token || this.editing || !this.popover) return;
        this.renderPreview(pop, anchor, null, false);
        this.positionPopover(anchor);
      });
  }

  renderPreview(pop, anchor, data, loading) {
    pop.textContent = "";
    const url = anchor.href;
    let host = "";
    try {
      host = new URL(url).hostname;
    } catch { }

    if (data?.image) {
      const img = document.createElement("img");
      img.alt = "";
      Object.assign(img.style, {
        width: "100%",
        height: "140px",
        objectFit: "cover",
        display: "none",
        background: "#f3f3f3",
      });
      img.onload = () => {
        img.style.display = "block";
        this.positionPopover(anchor);
      };
      img.onerror = () => img.remove();
      img.src = data.image;
      pop.appendChild(img);
    }

    const body = document.createElement("div");
    body.style.padding = "10px 12px";

    const site = document.createElement("div");
    Object.assign(site.style, {
      display: "flex",
      alignItems: "center",
      gap: "6px",
      color: "#5f6368",
      fontSize: "12px",
      marginBottom: "4px",
    });
    const fav = document.createElement("img");
    fav.src =
      data?.logo ||
      `https://www.google.com/s2/favicons?domain=${encodeURIComponent(host)}&sz=64`;
    fav.width = 16;
    fav.height = 16;
    fav.alt = "";
    fav.onerror = () => fav.remove();
    const siteName = document.createElement("span");
    siteName.textContent = data?.siteName || host || url;
    site.append(fav, siteName);
    body.appendChild(site);

    if (loading && !data) {
      this.ensureShimmerStyle();
      const sk = (w, h, mb) => {
        const el = document.createElement("div");
        Object.assign(el.style, {
          width: w,
          height: h,
          marginBottom: mb,
          borderRadius: "4px",
          background: "linear-gradient(90deg,#eee 25%,#f7f7f7 50%,#eee 75%)",
          backgroundSize: "200% 100%",
          animation: "cdx-link-shimmer 1.2s infinite linear",
        });
        return el;
      };
      body.append(sk("85%", "16px", "6px"), sk("100%", "12px", "4px"), sk("70%", "12px", "8px"));
    } else {
      const title = document.createElement("div");
      title.textContent = data?.title || host || url;
      Object.assign(title.style, {
        fontSize: "15px",
        fontWeight: "600",
        color: "#1a0dab",
        marginBottom: "4px",
        overflow: "hidden",
        display: "-webkit-box",
        WebkitLineClamp: "2",
        WebkitBoxOrient: "vertical",
      });
      body.appendChild(title);

      if (data?.description) {
        const desc = document.createElement("div");
        desc.textContent = data.description;
        Object.assign(desc.style, {
          color: "#4d5156",
          lineHeight: "1.4",
          marginBottom: "6px",
          overflow: "hidden",
          display: "-webkit-box",
          WebkitLineClamp: "3",
          WebkitBoxOrient: "vertical",
        });
        body.appendChild(desc);
      }
    }

    const urlEl = document.createElement("div");
    urlEl.textContent = url;
    Object.assign(urlEl.style, {
      color: "#188038",
      fontSize: "12px",
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
      marginBottom: "8px",
    });
    body.appendChild(urlEl);

    const actions = document.createElement("div");
    Object.assign(actions.style, {
      display: "flex",
      gap: "8px",
      borderTop: "1px solid #eee",
      paddingTop: "8px",
    });
    actions.append(
      this.makeAction("Open", () => window.open(url, "_blank", "noopener,noreferrer")),
      this.makeAction("Edit", () => this.startEdit(anchor)),
      this.makeAction("Unlink", () => this.unlink(anchor), "#d93025")
    );
    body.appendChild(actions);

    pop.appendChild(body);
  }

  ensureShimmerStyle() {
    if (document.getElementById("cdx-link-shimmer-style")) return;
    const style = document.createElement("style");
    style.id = "cdx-link-shimmer-style";
    style.textContent =
      "@keyframes cdx-link-shimmer{0%{background-position:200% 0}100%{background-position:-200% 0}}";
    document.head.appendChild(style);
  }

  makeAction(label, onClick, color = "#1a73e8") {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = label;
    Object.assign(btn.style, {
      background: "none",
      border: "none",
      padding: "2px 4px",
      cursor: "pointer",
      fontSize: "13px",
      fontWeight: "500",
      color,
    });
    btn.addEventListener("mousedown", (e) => e.preventDefault());
    btn.addEventListener("click", onClick);
    return btn;
  }

  startEdit(anchor) {
    if (!this.popover) return;
    this.editing = true;
    const pop = this.popover;
    pop.textContent = "";

    const wrap = document.createElement("div");
    wrap.style.padding = "10px 12px";

    const label = document.createElement("div");
    label.textContent = "Edit link";
    Object.assign(label.style, { fontWeight: "600", marginBottom: "6px" });

    const input = document.createElement("input");
    input.type = "text";
    input.value = anchor.getAttribute("href") || "";
    Object.assign(input.style, {
      width: "100%",
      boxSizing: "border-box",
      padding: "6px 8px",
      border: "1px solid #ccc",
      borderRadius: "4px",
      fontSize: "14px",
      outline: "none",
    });

    const row = document.createElement("div");
    Object.assign(row.style, { display: "flex", gap: "8px", marginTop: "8px" });

    const save = () => {
      const url = normalizeUrl(input.value);
      if (!url) {
        input.style.borderColor = "#d93025";
        return;
      }
      anchor.href = url;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      this.prefetch(url);
      this.editing = false;
      this.hidePopover(true);
    };
    const cancel = () => {
      this.editing = false;
      this.showPopover(anchor);
    };

    row.append(this.makeAction("Save", save), this.makeAction("Cancel", cancel, "#5f6368"));
    wrap.append(label, input, row);
    pop.appendChild(wrap);

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        save();
      }
      if (e.key === "Escape") cancel();
    });

    input.focus();
    input.select();
  }

  positionPopover(anchor) {
    if (!this.popover) return;
    const rect = anchor.getBoundingClientRect();
    const popRect = this.popover.getBoundingClientRect();

    let left = rect.left + window.scrollX;
    const maxLeft = window.scrollX + document.documentElement.clientWidth - popRect.width - 8;
    left = Math.max(window.scrollX + 8, Math.min(left, maxLeft));

    let top = rect.bottom + window.scrollY + 6;
    if (rect.bottom + popRect.height + 12 > window.innerHeight && rect.top > popRect.height + 12) {
      top = rect.top + window.scrollY - popRect.height - 6;
    }

    this.popover.style.left = `${left}px`;
    this.popover.style.top = `${top}px`;
  }

  hidePopover(force = false) {
    if (this.editing && !force) return;
    clearTimeout(this.showTimer);
    clearTimeout(this.hideTimer);
    this.token++;
    this.editing = false;
    this.activeAnchor = null;
    if (this.popover) {
      this.popover.remove();
      this.popover = null;
    }
  }

  /** Remove the link but keep inner formatting (bold, italic, ...) */
  unlink(anchor) {
    this.hidePopover(true);
    const parent = anchor.parentNode;
    if (!parent) return;
    while (anchor.firstChild) parent.insertBefore(anchor.firstChild, anchor);
    anchor.remove();
  }
}

/* ==================================================================== */
/* Editor.js inline tool                                                 */
/* ==================================================================== */

let controller = null;

function ensureController(config) {
  if (!controller) controller = new LinkPreviewController(config || {});
  controller.start();
  return controller;
}

export default class CustomHyperlink {
  static get isInline() {
    return true;
  }

  static get title() {
    return "Link";
  }

  static get shortcut() {
    return "CMD+L";
  }

  static get sanitize() {
    return {
      a: { href: true, target: true, rel: true, class: true },
    };
  }

  /** Called by Editor.js at editor init – hover previews work from the first hover */
  static prepare({ config } = {}) {
    if (controller) controller.stop();
    controller = null;
    ensureController(config);
  }

  /** Called by Editor.js when the editor is destroyed */
  static reset() {
    if (controller) controller.stop();
    controller = null;
  }

  constructor({ api, config }) {
    this.api = api;
    this.config = config || {};
    this.tag = "A";
    this.class = LINK_CLASS;

    this.input = null;
    this.inputWrapper = null;

    // fallback in case prepare() was not called
    this.preview = ensureController(this.config);
  }

  render() {
    this.button = document.createElement("button");
    this.button.type = "button";
    this.button.innerHTML = `
      <svg width="20" height="20" viewBox="0 0 24 24"
           fill="none" xmlns="http://www.w3.org/2000/svg"
           stroke="currentColor" stroke-width="2"
           stroke-linecap="round" stroke-linejoin="round">
        <path d="M9 17h6l3-3v-4"/>
        <path d="M15 7H9l-3 3v4"/>
        <path d="m9 12 6 0"/>
      </svg>
    `;
    this.button.classList.add(this.api.styles.inlineToolButton);
    return this.button;
  }
  surround(range) {
    if (!range) return;

    const existingLink = this.api.selection.findParentTag(this.tag);   // <-- no this.class
    if (existingLink) {
      this.removeInput();
      ensureController(this.config).unlink(existingLink);
      return;
    }
    this.showInput(range);
  }

  checkState() {
    const anchor = this.api.selection.findParentTag(this.tag);         // <-- no this.class
    this.button.classList.toggle(this.api.styles.inlineToolButtonActive, !!anchor);
  }

  showInput(range) {
    this.removeInput();

    this.inputWrapper = document.createElement("div");
    Object.assign(this.inputWrapper.style, {
      position: "absolute",
      background: "#fff",
      border: "1px solid #ddd",
      padding: "6px 8px",
      borderRadius: "6px",
      boxShadow: "0 2px 8px rgba(0,0,0,0.15)",
      zIndex: "9999",
    });

    this.input = document.createElement("input");
    this.input.type = "text";
    this.input.placeholder = "Add a link";
    Object.assign(this.input.style, {
      border: "none",
      outline: "none",
      width: "180px",
      fontSize: "14px",
    });

    this.inputWrapper.appendChild(this.input);
    document.body.appendChild(this.inputWrapper);

    const rect = range.getBoundingClientRect();
    this.inputWrapper.style.top = `${rect.bottom + window.scrollY + 5}px`;
    this.inputWrapper.style.left = `${rect.left + window.scrollX}px`;

    this.input.focus();

    this.input.addEventListener("keydown", (e) => {
      if (e.key === "Enter") {
        e.preventDefault();
        const url = normalizeUrl(this.input.value);
        if (url) this.applyLink(range, url);
        this.removeInput();
      }
      if (e.key === "Escape") this.removeInput();
    });

    const outsideClickHandler = (e) => {
      if (this.inputWrapper && !this.inputWrapper.contains(e.target)) {
        this.removeInput();
      }
      if (!this.inputWrapper) {
        document.removeEventListener("mousedown", outsideClickHandler);
      }
    };
    document.addEventListener("mousedown", outsideClickHandler);
  }

  applyLink(range, url) {
    const selectedText = range.extractContents();
    const anchor = document.createElement(this.tag);
    anchor.href = url;
    anchor.target = "_blank";
    anchor.rel = "noopener noreferrer";
    anchor.classList.add(this.class);
    anchor.appendChild(selectedText);
    range.insertNode(anchor);

    ensureController(this.config).prefetch(url);
  }

  removeInput() {
    if (this.inputWrapper) {
      this.inputWrapper.remove();
      this.inputWrapper = null;
      this.input = null;
    }
  }

  destroy() {
    this.removeInput();
  }
}