import { createContext, useContext } from "react";

export const EditorContext = createContext(null);

export const useEditor = () => {
    const ctx = useContext(EditorContext);
    if (!ctx) throw new Error("useEditor must be used inside <EditorContext.Provider>");
    return ctx;
};