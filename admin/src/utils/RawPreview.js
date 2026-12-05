const scriptCache = {};
const loadScript = (src) =>
(scriptCache[src] ||= new Promise((resolve, reject) => {
  const s = document.createElement("script");
  s.src = src;
  s.async = true;
  s.onload = resolve;
  s.onerror = () => { delete scriptCache[src]; reject(new Error(`Could not load ${src}`)); };
  document.head.appendChild(s);
}));

export default class RawPreview {
  static get toolbox() {
    return {
      title: "Embed",
      icon: '<svg width="17" height="15"><path d="M7.7 0L0 7.5L7.7 15l1.2-1.2L2.4 7.5l6.5-6.3L7.7 0zm1.6 0l7.7 7.5l-7.7 7.5l-1.2-1.2l6.5-6.3l-6.5-6.3L9.3 0z"/></svg>',
    };
  }

  static get isReadOnlySupported() {
    return true;
  }

  constructor({ data, readOnly }) {
    this.data = data || {};
    this.readOnly = Boolean(readOnly);
    this.wrapper = null;
    this.textarea = null;
    this.preview = null;
    this.timer = null;
  }

  // inert parse (a <template> never runs scripts or loads images), then drop scripts and unsafe attributes
  sanitizeHTML(html) {
    const t = document.createElement("template");
    t.innerHTML = html || "";
    t.content.querySelectorAll("script, style, object, embed").forEach((n) => n.remove());
    t.content.querySelectorAll("*").forEach((el) => {
      [...el.attributes].forEach((a) => {
        const name = a.name.toLowerCase();
        if (
          name.startsWith("on") ||
          name === "srcdoc" ||
          (["href", "src"].includes(name) && /^\s*javascript:/i.test(a.value))
        ) {
          el.removeAttribute(a.name);
        }
      });
    });
    return t.innerHTML;
  }

  async refreshPreview() {
    if (!this.preview) return;
    const raw = this.textarea ? this.textarea.value : this.data.html || "";
    this.preview.innerHTML = this.sanitizeHTML(raw);

    try {
      if (/twitter-tweet/i.test(raw)) {
        await loadScript("https://platform.twitter.com/widgets.js");
        window.twttr?.widgets?.load(this.preview);
      }
      if (/instagram-media/i.test(raw)) {
        await loadScript("https://www.instagram.com/embed.js");
        window.instgrm?.Embeds?.process();
      }
    } catch (err) {
      console.error("Embed script failed to load:", err);
    }
  }

  render() {
    this.wrapper = document.createElement("div");
    this.wrapper.classList.add("raw-preview-wrapper");

    this.preview = document.createElement("div");
    this.preview.classList.add("raw-preview");

    if (!this.readOnly) {
      this.textarea = document.createElement("textarea");
      this.textarea.classList.add("cdx-input");
      this.textarea.placeholder = "Paste your HTML code...";
      this.textarea.value = this.data.html || "";

      this.textarea.addEventListener("input", () => {
        this.data.html = this.textarea.value;
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.refreshPreview(), 400);
      });
      this.wrapper.appendChild(this.textarea);
    }

    this.wrapper.appendChild(this.preview);
    this.refreshPreview();
    return this.wrapper;
  }

  validate(data) {
    return Boolean(data.html && data.html.trim());
  }

  save() {
    return { html: this.textarea ? this.textarea.value : this.data.html || "" };
  }

  destroy() {
    clearTimeout(this.timer);
  }
}