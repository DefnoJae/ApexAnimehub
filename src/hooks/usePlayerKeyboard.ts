import { RefObject, useEffect, useRef } from "react";
interface Controls {
  toggle: () => unknown;
  seek: (seconds: number) => unknown;
  fullscreen: () => unknown;
  next: () => unknown;
  captions?: () => unknown;
  previous: () => unknown;
  error: (reason: unknown) => void;
}
// Parent-frame shortcuts must run before Space activates the focused toolbar
// button. Keys inside a cross-origin video frame remain with its native player.
export function usePlayerKeyboard(
  root: RefObject<HTMLDivElement>,
  controls: Controls,
  enabled = true,
) {
  const current = useRef(controls);
  current.current = controls;
  useEffect(() => {
    // Mini mode leaves the page interactive, so parent-frame shortcuts must not
    // hijack keys while the user browses or types elsewhere on the site.
    if (!enabled) return;
    let active = true;
    const focus = () => root.current?.focus({ preventScroll: true });
    focus();
    const keydown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey
      )
        return;
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(
          'input,textarea,select,[role="combobox"],[contenteditable]:not([contenteditable="false"]),[role="textbox"],[role="slider"],.signsync-panel,.anipm-resume-prompt,.apex-player-menu,.apex-player-episodes',
        )
      )
        return;
      const key = event.key.toLowerCase();
      let action: (() => unknown) | undefined;
      if (key === "arrowleft") action = () => current.current.seek(-10);
      else if (key === "arrowright") action = () => current.current.seek(10);
      else if (!event.repeat) {
        if (key === " " || key === "spacebar")
          action = () => current.current.toggle();
        if (key === "f") action = () => current.current.fullscreen();
        if (key === "n") action = () => current.current.next();
        if (key === "c") action = current.current.captions;
        if (key === "b") action = () => current.current.previous();
      }
      // Suppress repeated Space/F too, so they cannot click a focused button.
      if (
        !action &&
        !(event.repeat && [" ", "spacebar", "f", "n", "b"].includes(key))
      )
        return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (action)
        try {
          void Promise.resolve(action()).catch((reason) => {
            if (active) current.current.error(reason);
          });
        } catch (reason) {
          if (active) current.current.error(reason);
        }
    };
    document.addEventListener("keydown", keydown, true);
    document.addEventListener("fullscreenchange", focus);
    return () => {
      active = false;
      document.removeEventListener("keydown", keydown, true);
      document.removeEventListener("fullscreenchange", focus);
    };
  }, [root, enabled]);
}
