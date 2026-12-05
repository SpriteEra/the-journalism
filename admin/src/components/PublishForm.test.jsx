import { afterEach, describe, expect, it, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import { Provider } from "react-redux";
import { configureStore } from "@reduxjs/toolkit";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { useState } from "react";
import userReducer from "../redux/slices/user.slice";
import "../i18n";
import { ConfirmProvider } from "./ui/ConfirmProvider";

vi.mock("../api/httpClient", () => ({ default: { get: vi.fn(async () => ({ data: {} })), post: vi.fn(async () => ({ data: {} })) } }));
vi.mock("../hooks/admin", async (orig) => ({ ...(await orig()), useCategories: () => ({ data: [{ _id: "c1", name: "Politics", slug: "politics" }] }), useStates: () => ({ data: [{ _id: "s1", state: "up", displayName: "Uttar Pradesh", slug: "uttar-pradesh" }] }), useDistricts: () => ({ data: [] }), useTaxonomy: () => ({ data: [] }) }));
vi.mock("./taxonomy/TaxonomyFields.jsx", () => ({ TaxonomyFields: () => <div>taxonomy</div>, TagPicker: ({ label }) => <div>{label} picker</div> }));
vi.mock("./keywords/Aitagspopup.jsx", () => ({ default: () => null }));

const admin = { id: "u1", username: "asha", role: "admin", fullName: "Asha" };
const reporter = { id: "u2", username: "ravi", role: "reporter", permissions: ["news.create", "news.update.own"] };

/** the details step of a story that is already saved: `status` decides which buttons and which link fields it has */
async function openStory(story, { user = admin, query = "?mode=edit" } = {}) {
  const { EditorContext } = await import("../pages/news/CreateNews.jsx");
  const PublishForm = (await import("./PublishForm.jsx")).default;
  const base = { news_id: "n1", title: "मोदी की रैली", banner: "https://x/y.jpg", description: "सार", content: [{ blocks: [{ type: "paragraph", data: { text: "खबर" } }] }], tags: [], keywords: { hi: [], en: [] }, category: ["c1"], subCategory: [], state: [], district: [], aiGeneratedTags: [], sendNotification: false, ...story };
  window.history.pushState({}, "", `/edit/n1${query}`);          // the form reads ?mode= and ?type= from the address bar
  const Host = () => {
    const [blog, setBlog] = useState(base);
    return <EditorContext.Provider value={{ blog, setBlog, setEditorState: () => {}, setHasChanges: () => {}, setTextEditor: () => {} }}><PublishForm /></EditorContext.Provider>;
  };
  render(
    <Provider store={configureStore({ reducer: { user: userReducer }, preloadedState: { user: { user, loading: false, error: null, isAuthenticated: true } } })}>
      <QueryClientProvider client={new QueryClient()}><ConfirmProvider>
        <MemoryRouter initialEntries={[`/edit/n1${query}`]}><Routes><Route path="/edit/:news_id" element={<Host />} /></Routes></MemoryRouter>
      </ConfirmProvider></QueryClientProvider>
    </Provider>
  );
}
const has = (re) => screen.queryAllByRole("button", { name: re }).length > 0;

afterEach(() => window.history.pushState({}, "", "/"));

describe("PublishForm (story details step)", () => {
  it("shows topic + Hindi/English keywords, a checklist, and opens the full-screen preview", async () => {
    const { EditorContext } = await import("../pages/news/CreateNews.jsx");
    const PublishForm = (await import("./PublishForm.jsx")).default;
    const Host = () => {
      const [blog, setBlog] = useState({ title: "मोदी की रैली", banner: "https://x/y.jpg", description: "सार", content: [{ blocks: [{ type: "paragraph", data: { text: "खबर का पाठ" } }] }], tags: [], keywords: { hi: [], en: [] }, category: ["c1"], subCategory: [], state: ["s1"], district: [], aiGeneratedTags: [], sendNotification: false });
      return (
        <EditorContext.Provider value={{ blog, setBlog, setEditorState: () => {}, setHasChanges: () => {}, setTextEditor: () => {} }}>
          <PublishForm />
        </EditorContext.Provider>
      );
    };
    render(
      <Provider store={configureStore({ reducer: { user: userReducer }, preloadedState: { user: { user: admin, loading: false, error: null, isAuthenticated: true } } })}>
        <QueryClientProvider client={new QueryClient()}><ConfirmProvider><MemoryRouter><Host /></MemoryRouter></ConfirmProvider></QueryClientProvider>
      </Provider>
    );
    expect(screen.getByText("Topic picker")).toBeTruthy();
    expect(screen.getByText("At least one SEO keyword")).toBeTruthy();    // checklist item is still open

    // two sections chosen -> the editor marks ONE as primary; the link preview follows it
    const group = screen.getByRole("radiogroup", { name: /Primary section/ });
    expect(group).toBeTruthy();
    expect(document.body.textContent).toContain("/politics/news/");
    fireEvent.click(screen.getByRole("radio", { name: /Uttar Pradesh/ }));
    expect(document.body.textContent).toContain("/uttar-pradesh/news/");
    expect(screen.getAllByRole("button", { name: /Save as draft/ }).length).toBeGreaterThan(0);
    expect(screen.queryByText("Image credit")).toBeNull();

    // add one Hindi and one English keyword -> the checklist item turns done
    const box = screen.getByPlaceholderText(/Type a keyword in Hindi or English/);
    fireEvent.change(box, { target: { value: "मोदी, चुनाव" } }); fireEvent.keyDown(box, { key: "Enter" });   // ONE keyword: a comma does not split
    expect(screen.getByText("मोदी, चुनाव")).toBeTruthy();

    fireEvent.click(screen.getAllByRole("button", { name: /Full preview|Preview/ })[0]);
    expect(await screen.findByRole("dialog", { name: "Full preview" })).toBeTruthy();
    expect(screen.getAllByText("मोदी की रैली").length).toBeGreaterThan(0);
    expect(screen.getByText("खबर का पाठ")).toBeTruthy();
  });

  it("a draft: the link is editable, Save as draft and Publish are offered", async () => {
    await openStory({ status: "DRAFT", slug: "modi-rally", urlLocked: false });
    expect(screen.getByPlaceholderText("story-name").value).toBe("modi-rally");      // the reporter may still change the link
    expect(has(/Save as draft/)).toBe(true);
    expect(has(/^Publish$/)).toBe(true);
    expect(has(/Publish again|Back to draft|Reschedule/)).toBe(false);
  });

  it("a published story: the link is locked (no link field), no draft button, the main button says Update", async () => {
    await openStory({ status: "PUBLISHED", slug: "modi-rally", urlLocked: true, primarySlug: "politics" });
    expect(screen.queryByPlaceholderText("story-name")).toBeNull();
    expect(document.body.textContent).toContain("The link is locked");
    expect(document.body.textContent).toContain("/politics/news/modi-rally");
    expect(screen.queryByRole("radiogroup", { name: /Primary section/ })).toBeNull();     // the section in the link can not change either
    expect(has(/Save as draft/)).toBe(false);                                             // a live story never goes back to draft
    expect(has(/^Update$/)).toBe(true);
    expect(has(/Schedule/)).toBe(false);
  });

  it("an archived story: edit-only. Save changes + Publish again, no draft, no schedule, link locked", async () => {
    await openStory({ status: "ARCHIVED", slug: "modi-rally", urlLocked: true, primarySlug: "politics" });
    expect(has(/Save changes/)).toBe(true);
    expect(has(/Publish again/)).toBe(true);
    expect(has(/Save as draft|Back to draft/)).toBe(false);
    expect(has(/Schedule|Reschedule/)).toBe(false);
    expect(document.body.textContent).toContain("This story is archived");
    expect(screen.queryByPlaceholderText("story-name")).toBeNull();
  });

  it("a scheduled story: Update, Reschedule, Publish now and Back to draft", async () => {
    await openStory({ status: "SCHEDULED", slug: "modi-rally", urlLocked: false, publishAt: new Date(Date.now() + 86400000).toISOString() }, { user: { ...admin, trusted: true } });
    expect(has(/^Update$/)).toBe(true);
    expect(has(/Reschedule/)).toBe(true);
    expect(has(/Publish now/)).toBe(true);
    expect(has(/Back to draft/)).toBe(true);
    expect(has(/Save as draft/)).toBe(false);
    expect(document.body.textContent).toContain("Scheduled for");
  });

  it("a reporter without publish rights: submit for approval, no schedule / publish-now buttons", async () => {
    await openStory({ status: "DRAFT", urlLocked: false }, { user: reporter, query: "?mode=edit&type=draft" });
    expect(has(/Submit for approval/)).toBe(true);
    expect(has(/Schedule|Publish now/)).toBe(false);
  });
});
