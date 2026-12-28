# Display management

- Displays are remembered by key (`label|WxH`), because OS display ids change between boots. Two identical screens are told apart by a `#n` suffix in left-to-right order.
- Choice of audience display: the remembered one if connected; otherwise the first non-primary; otherwise the primary, in a normal movable window so it can never cover the operator's controls.
- Audience display unplugged while live: the live state is untouched, the output window is **closed to a safe state (hidden)**, never moved onto the operator's screen, and `output.message` explains. When it is reconnected the output returns to it, on the same slide.
- Resolution or scale change: the window is re-fitted to the display's new bounds. Slides are laid out in stage pixels, so they only rescale.
- Escape leaves fullscreen only when the audience window has focus or the operator uses the shortcut.
