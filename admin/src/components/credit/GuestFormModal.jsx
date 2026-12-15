import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import toast from "react-hot-toast";
import { Alert, Button, Field, Input, Modal, Textarea } from "../ui";
import httpClient from "../../api/httpClient";
import { errMsg } from "../../lib/api";
import { ABOUT_MAX, ABOUT_MIN, USERNAME_RE } from "../../lib/credit";
import PhotoField from "./PhotoField";

/**
 * Create a guest (needs guest.create): full name, username, profile photo, about, designation.
 * A guest can be credited on stories but can never sign in. Somebody who can create reporters promotes them later.
 * onCreated(person) gets the card the API returns ({ _id, username, fullName, profile, designation, isGuest }).
 */
export default function GuestFormModal({ onClose, onCreated, initialName = "" }) {
  const qc = useQueryClient();
  const [f, setF] = useState({ fullName: initialName, username: "", about: "", designation: "" });
  const [photo, setPhoto] = useState({ blob: null, url: "" });
  const [errors, setErrors] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (k) => (e) => { setF((s) => ({ ...s, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };

  const validate = () => {
    const e = {};
    if (f.fullName.trim().length < 2) e.fullName = "Enter the full name";
    if (!USERNAME_RE.test(f.username.trim())) e.username = "3–30 characters: letters, numbers, dot, dash or underscore";
    const about = f.about.trim();
    if (!about) e.about = "Write a short bio";
    else if (about.length < ABOUT_MIN) e.about = `Write at least ${ABOUT_MIN} characters`;
    setErrors(e);
    return !Object.keys(e).length;
  };

  const submit = async (ev) => {
    ev.preventDefault();
    if (!validate()) return;
    const fd = new FormData();
    fd.append("fullName", f.fullName.trim());
    fd.append("username", f.username.trim());
    fd.append("about", f.about.trim());
    if (f.designation.trim()) fd.append("designation", f.designation.trim());
    if (photo.blob) fd.append("profile", photo.blob, "profile.jpg");
    setBusy(true);
    try {
      const { data } = await httpClient.post("/credit/guest-reporter", fd);
      toast.success("Guest created");
      qc.invalidateQueries({ queryKey: ["users"] });
      qc.invalidateQueries({ queryKey: ["credit-people"] });
      onCreated?.(data.reporter);
      onClose();
    } catch (err) { toast.error(errMsg(err, "Could not create the guest")); } finally { setBusy(false); }
  };

  return (
    <Modal open onClose={onClose} title="Add guest" description="A guest can be credited on stories. They cannot sign in."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="guest-form" loading={busy}>Create guest</Button></>}>
      <form id="guest-form" onSubmit={submit} noValidate className="space-y-4">
        <PhotoField value={photo} onChange={setPhoto} hint="Optional · shown next to the story byline" />
        <Field label="Full name" required error={errors.fullName}><Input value={f.fullName} onChange={set("fullName")} maxLength={60} className="hindi-font" placeholder="e.g. Ravi Kumar / रवि कुमार" autoFocus data-autofocus /></Field>
        <Field label="Username" required error={errors.username} hint="Used in the author page link. Cannot be changed later">
          <Input value={f.username} onChange={set("username")} maxLength={30} autoComplete="off" autoCapitalize="none" spellCheck={false} placeholder="e.g. ravi.kumar" />
        </Field>
        <Field label="Designation" hint="Optional"><Input value={f.designation} onChange={set("designation")} maxLength={80} className="hindi-font" placeholder="e.g. Guest columnist" /></Field>
        <Field label="About" required error={errors.about} hint={`${f.about.trim().length}/${ABOUT_MAX} · minimum ${ABOUT_MIN} characters`}>
          <Textarea rows={4} value={f.about} maxLength={ABOUT_MAX} onChange={set("about")} className="hindi-font" placeholder="A few lines about the person" />
        </Field>
        <Alert tone="info">Guests have no email or password and cannot sign in. Somebody who is allowed to create reporters can promote them later.</Alert>
      </form>
    </Modal>
  );
}
