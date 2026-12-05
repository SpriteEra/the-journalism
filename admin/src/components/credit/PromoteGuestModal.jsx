import { useState } from "react";
import toast from "react-hot-toast";
import { Wand2 } from "lucide-react";
import { Alert, Button, Field, Input, Modal, Select, Textarea } from "../ui";
import httpClient from "../../api/httpClient";
import usePermission from "../../hooks/usePermission";
import { useApiMutation, useRoles } from "../../hooks/admin";
import { ABOUT_MAX, ABOUT_MIN, makePassword } from "../../lib/credit";
import PhotoField from "./PhotoField";

/**
 * Promote a guest to a reporter (needs user.create). No verification step: this IS the decision.
 * The guest gets a real email + password. A role other than "reporter" also needs user.assign.role.
 * A reporter needs a photo and an about text (20+ characters): they are asked for here when the guest has none.
 */
export default function PromoteGuestModal({ user, onClose }) {
  const { can } = usePermission();
  const { data: roles = [] } = useRoles();
  const [f, setF] = useState({ email: "", password: "", role: "reporter", about: user.about || "" });
  const [photo, setPhoto] = useState({ blob: null, url: user.profile || "" });
  const [generated, setGenerated] = useState("");
  const [errors, setErrors] = useState({});
  const set = (k) => (e) => { setF((s) => ({ ...s, [k]: e.target.value })); setErrors((x) => ({ ...x, [k]: undefined })); };
  const needAbout = (user.about || "").trim().length < ABOUT_MIN;
  const needPhoto = !user.profile;
  const roleOptions = roles.filter((r) => r.isActive && r.name !== "guest").map((r) => ({ value: r.name, label: r.displayName || r.name }));

  const promote = useApiMutation(async () => {
    const fd = new FormData();
    fd.append("email", f.email.trim()); fd.append("password", f.password);
    if (can("user.assign.role")) fd.append("role", f.role);
    if (needAbout) fd.append("about", f.about.trim());
    if (photo.blob) fd.append("profile", photo.blob, "profile.jpg");
    return (await httpClient.patch(`/guests/${user._id}/promote`, fd)).data;
  }, { invalidate: ["users", "user", "credit-people"], onSuccess: onClose, success: `${user.fullName || user.username} is now a reporter` });

  const submit = (e) => {
    e.preventDefault();
    const er = {};
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) er.email = "Enter a real email address";
    if (f.password.length < 5) er.password = "At least 5 characters";
    if (needAbout && f.about.trim().length < ABOUT_MIN) er.about = `Write at least ${ABOUT_MIN} characters`;
    if (needPhoto && !photo.blob) er.photo = "A profile photo is required";
    setErrors(er);
    if (Object.keys(er).length) return toast.error(Object.values(er)[0]);
    promote.mutate();
  };

  return (
    <Modal open onClose={onClose} title={`Promote ${user.fullName || user.username} to reporter`} description="They will be able to sign in with this email and password."
      footer={<><Button variant="outline" onClick={onClose}>Cancel</Button><Button type="submit" form="promote-form" loading={promote.isPending}>Promote</Button></>}>
      <form id="promote-form" onSubmit={submit} noValidate className="space-y-4">
        <Field label="Email" required error={errors.email}><Input type="email" value={f.email} onChange={set("email")} autoComplete="off" autoFocus data-autofocus /></Field>
        <Field label="Password" required error={errors.password} hint="They can change it after signing in">
          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="flex-1"><Input type="password" value={f.password} onChange={(e) => { setGenerated(""); set("password")(e); }} autoComplete="new-password" /></div>
            <Button type="button" variant="outline" leftIcon={Wand2} onClick={() => { const pw = makePassword(); setF((s) => ({ ...s, password: pw })); setGenerated(pw); }}>Generate</Button>
          </div>
          {generated && (
            <p className="mt-2 flex flex-wrap items-center gap-x-2 rounded-xl bg-surface-2 px-3 py-2 text-sm">
              <span className="text-fg-subtle">Generated:</span><code className="break-all font-mono font-semibold text-fg">{generated}</code>
              <button type="button" onClick={() => navigator.clipboard?.writeText(generated).then(() => toast.success("Copied"))} className="ml-auto text-xs font-medium text-primary hover:underline">Copy</button>
            </p>
          )}
        </Field>
        {can("user.assign.role") && <Field label="Role" hint="Decides what they can do"><Select value={f.role} onChange={set("role")} options={roleOptions.length ? roleOptions : [{ value: "reporter", label: "Reporter" }]} /></Field>}
        {needPhoto && <PhotoField value={photo} onChange={(p) => { setPhoto(p); setErrors((x) => ({ ...x, photo: undefined })); }} required error={errors.photo} hint="A reporter needs a profile photo" />}
        {needAbout && (
          <Field label="About" required error={errors.about} hint={`${f.about.trim().length}/${ABOUT_MAX} · used for the author page`}>
            <Textarea rows={4} value={f.about} maxLength={ABOUT_MAX} onChange={set("about")} className="hindi-font" />
          </Field>
        )}
        <Alert tone="info">They start with the permissions of the chosen role. Extra permissions and auto-publish can be set afterwards from their profile.</Alert>
      </form>
    </Modal>
  );
}
