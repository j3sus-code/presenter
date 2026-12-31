# Operator front end

- React 19, Tailwind 4, Radix primitives in the shadcn/ui pattern, Zustand, dnd-kit. No router library: the current page is store state, since there are no URLs in a desktop app.
- `window.Graceland` is the only way out. ESLint blocks `electron` and `node:*` imports in renderers.
- **Three kinds of state:** *live state* is a read-only copy pushed from main; *library data* is fetched and refetched on `data.changed`; *the open document* is local with undo history and autosave.
- **Selected** (armed, green) and **on air** (red) are separate. Selecting never changes the audience.
- Slides are always drawn by `src/renderer/render/SlideView.tsx`.
