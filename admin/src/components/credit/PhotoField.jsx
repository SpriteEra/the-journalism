import { useRef, useState } from "react";
import toast from "react-hot-toast";
import { Camera } from "lucide-react";
import { Button, ImageCropper } from "../ui";
import { cn } from "../../lib/cn";

/**
 * Round profile photo with crop. value = { blob, url } ; onChange({ blob, url }).
 * Same rules as the reporter form: JPG / PNG / WebP, cropped to a square.
 */
export default function PhotoField({ value, onChange, label = "Profile photo", required = false, error, hint = "JPG, PNG or WebP. You can crop and zoom it after choosing." }) {
  const ref = useRef(null);
  const [cropSrc, setCropSrc] = useState("");
  const pick = (e) => {
    const file = e.target.files?.[0]; e.target.value = "";
    if (!file) return;
    if (!/^image\/(png|jpe?g|webp)$/i.test(file.type)) return toast.error("Choose a JPG, PNG or WebP image");
    if (file.size > 10 * 1024 * 1024) return toast.error("Image is larger than 10 MB");
    setCropSrc(URL.createObjectURL(file));
  };
  return (
    <div className="flex items-center gap-4" {...(error ? { "data-invalid": true } : {})}>
      <button type="button" onClick={() => ref.current?.click()} aria-label={`Choose ${label.toLowerCase()}`}
        className={cn("group relative size-20 shrink-0 overflow-hidden rounded-full border-2 border-dashed bg-surface-2 transition-colors", error ? "border-danger" : "border-line-strong hover:border-fg")}>
        {value?.url ? <img src={value.url} alt="" className="size-full object-cover" /> : <span className="grid size-full place-items-center text-fg-faint"><Camera className="size-7" /></span>}
      </button>
      <input ref={ref} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={pick} />
      <div className="min-w-0 text-sm">
        <p className="font-medium text-fg">{label}{required && <span className="text-danger"> *</span>}</p>
        <p className="text-xs text-fg-subtle">{hint}</p>
        {error && <p className="mt-1 text-xs text-danger">{error}</p>}
        <Button type="button" size="sm" variant="outline" leftIcon={Camera} className="mt-2" onClick={() => ref.current?.click()}>{value?.url ? "Change photo" : "Choose photo"}</Button>
      </div>
      <ImageCropper open={Boolean(cropSrc)} src={cropSrc} onClose={() => setCropSrc("")} onDone={(blob, url) => { onChange({ blob, url }); setCropSrc(""); }} />
    </div>
  );
}
