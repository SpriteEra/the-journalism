import ImageTool from "@editorjs/image";

/**
 * The normal Editor.js image block, but "Select an Image" opens our media library.
 * The saved data keeps the same shape, so old stories still load.
 * config.openPicker() must resolve to the picked item, or null if the picker was closed.
 */
export default class MediaImageTool extends ImageTool {
    // no image blocks from pasted or dropped files, URLs or <img> tags
    static get pasteConfig() {
        return false;
    }

    constructor(args) {
        super(args);
        this.ui.onSelectFile = async () => {
            const pick = await args.config.openPicker();
            if (!pick?.url) return;                       // cancelled: leave the block as it was

            this.image = {
                url: pick.url,
                mediaId: pick._id,
                alt: pick.altText || "",
                width: pick.width,
                height: pick.height,
            };
            if (pick.caption) {
                this.setTune("caption", true);            // the caption box is hidden until this is on
                this.ui.nodes.caption.textContent = pick.caption;   // plain text, not HTML
            }
            args.block.dispatchChange();                  // so autosave and undo see it
        };
    }
}