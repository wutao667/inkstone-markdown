/// <reference types="vite/client" />
declare module 'markdown-it-footnote';
declare module 'markdown-it-task-lists';
interface DocumentData { path: string | null; text: string; encoding: string; bom: boolean; newline: string; recovered?: boolean; unsaved?: boolean; moved?: boolean }
interface Recovery { id: string; path: string | null; date: string }
interface Window {
  desktop: {
    init(): Promise<Result<{ document: DocumentData; recent: string[]; recovery: Recovery[] }>>;
    open(path?: string): Promise<Result<void>>; newDocument(text?: string): Promise<Result<void>>;
    save(text: string, saveAs: boolean): Promise<Result<DocumentData | null>>;
    recent(): Promise<Result<string[]>>; clearRecent(): Promise<Result<void>>;
    reopen(encoding: string): Promise<Result<DocumentData>>;
    image(src: string): Promise<Result<{ url?: string; svg?: string }>>;
    link(href: string): Promise<Result<void>>;
    print(html: string, pdf: boolean): Promise<Result<boolean>>;
    resolveExternal(action: string): Promise<Result<DocumentData | null>>;
    recovery(id: string, action: string): Promise<Result<void>>;
    state(state: { dirty: boolean }): void; draft(text: string): void; close(): void;
    on(name: string, fn: (value?: any) => void): () => void;
  }
}
type Result<T> = { ok: true; value: T } | { ok: false; error: string };
