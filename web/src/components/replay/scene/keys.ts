// keys.ts decides what a key press means to the scene stage, apart from the DOM so it can be tested.

/** KeyPress is the part of a keyboard event the stage reads. */
export interface KeyPress {
  /** key is the event's key name, e.g. Escape. */
  key: string;
  /** handled is true when something nearer the focus already used the press, e.g. the open credit. */
  handled: boolean;
  /** tag is the focused element's tag name in upper case, e.g. INPUT. */
  tag: string;
  /** type is the focused input's type attribute, empty when it has none. */
  type: string;
  /** editable is true when the focused element is content editable. */
  editable: boolean;
}

// NOT_TEXT holds the input types that take no typed text, so Escape there still leaves the scene.
const NOT_TEXT = new Set(['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit']);

/** inTextField reports whether the focus is in a place that takes typed text. */
export function inTextField(tag: string, type: string, editable: boolean): boolean {
  if (editable) return true;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  return tag === 'INPUT' && !NOT_TEXT.has(type.toLowerCase());
}

/** escapeCloses reports whether a key press should close the scene, as its close button does. */
export function escapeCloses(k: KeyPress): boolean {
  return k.key === 'Escape' && !k.handled && !inTextField(k.tag, k.type, k.editable);
}
