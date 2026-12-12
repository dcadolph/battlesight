// Tests for the stage's Escape rule.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { escapeCloses } from './keys.ts';
import type { KeyPress } from './keys.ts';

test('Escape closes the scene only when nothing else wants it', () => {
  const base: KeyPress = { key: 'Escape', handled: false, tag: 'BODY', type: '', editable: false };
  const cases: [string, Partial<KeyPress>, boolean][] = [
    ['Escape on the page', {}, true],
    ['Escape on a button', { tag: 'BUTTON' }, true],
    ['Escape on the rail', { tag: 'DIV' }, true],
    ['Escape in a checkbox', { tag: 'INPUT', type: 'checkbox' }, true],
    ['another key', { key: 'Enter' }, false],
    ['the open credit took it', { handled: true }, false],
    ['a text input', { tag: 'INPUT', type: 'text' }, false],
    ['an input with no type', { tag: 'INPUT' }, false],
    ['a search input', { tag: 'INPUT', type: 'Search' }, false],
    ['a text area', { tag: 'TEXTAREA' }, false],
    ['a select', { tag: 'SELECT' }, false],
    ['content editable', { tag: 'DIV', editable: true }, false],
  ];
  for (const [name, over, want] of cases) assert.equal(escapeCloses({ ...base, ...over }), want, name);
});
