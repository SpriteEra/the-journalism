import ImageTool from "@editorjs/image";
import EditorjsList from "@editorjs/list";
import Header from "@editorjs/header";
import Paragraph from "@editorjs/paragraph";
import Checklist from "@editorjs/checklist";
import Embed from "@editorjs/embed";
import Quote from "@editorjs/quote";
import Warning from "@editorjs/warning";
import Table from "@editorjs/table";
import AlignmentTune from "editor-js-alignment-tune";
import Delimiter from "@editorjs/delimiter";
import ColorPicker from "editorjs-color-picker";
import RawPreview from "./RawPreview";
import CustomHyperlink from "./CustomHyperlink";
import TextBgColor from "./TextBgColor";
import TextColor from "./TextColor";


export const tools = {
  list: {
    class: EditorjsList,
    inlineToolbar: true,
    config: {
      defaultStyle: "unordered",
    },
  },

  paragraph: {
    class: Paragraph,
    tunes: ["alignmentTune"],
    inlineToolbar: ["customHyperlink", "bold", "italic", "textColor", "textBgColor"],
    config: {
      preserveBlank: true,
    },
    sanitizer: {
      a: { href: true, target: true, rel: true, class: true },
      mark: { class: true, style: true },
      span: { class: true, style: true },
    },
  },

  header: {
    class: Header,
    // needed so links and bold survive in pasted headings
    inlineToolbar: ["customHyperlink", "bold", "italic", "textColor", "textBgColor"],
    config: {
      placeholder: "Type Heading ....",
      levels: [2, 3, 4],
      defaultLevel: 2,
    },
    tunes: ["alignmentTune"],
  },
  customHyperlink: {
    class: CustomHyperlink,
    config: {
      // Optional: use your own backend instead of Microlink (recommended for production)
      // fetchPreview: async (url) => {
      //   const res = await fetch(`/api/link-preview?url=${encodeURIComponent(url)}`);
      //   return res.json(); // { title, description, image, logo, siteName }
      // },
    },
  },
  image: {
    class: ImageTool, // RichEditor replaces this with MediaImageTool
    config: {
      captionPlaceholder: "Enter a caption...",
    },
  },

  checklist: {
    class: Checklist,
    inlineToolbar: true,
  },

  embed: {
    class: Embed,
    config: {
      services: {
        youtube: {
          regex: /(?:https?:\/\/)?(?:www\.)?(?:youtu\.be\/|youtube\.com\/(?:watch\?v=|embed\/|shorts\/))([\w-]{11})[^\s]*/,
          embedUrl: "https://www.youtube.com/embed/<%= remote_id %>",
          html: '<iframe height="320" width="580" style="width:100%" frameborder="0" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>',
          height: 320,
          width: 580,
          id: (groups) => groups[0],
        },
        instagram: true,
        twitter: true,
        codepen: true,
      },
    },
  },
  raw: { class: RawPreview },

  warning: {
    class: Warning,
    inlineToolbar: true,
    shortcut: "CMD+SHIFT+W",
    config: {
      titlePlaceholder: "Title",
      messagePlaceholder: "Message",
    },
  },

  table: { class: Table, inlineToolbar: true },
  alignmentTune: { class: AlignmentTune },
  delimiter: Delimiter,
  ColorPicker: { class: ColorPicker },
  textColor: { class: TextColor },
  textBgColor: { class: TextBgColor },
  quote: { class: Quote, inlineToolbar: true },
};