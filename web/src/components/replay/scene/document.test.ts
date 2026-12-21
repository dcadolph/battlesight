// Tests for the text a chapter quotes from: when its link and button show, which links are
// offered, and when its reading may play.
// Run with Node's own runner, which strips the types:
// node --test web/src/components/replay/scene/document.test.ts

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { docHearable, docLink, docShown } from './document.ts';
import type { Scene, SceneDocument } from './types.ts';

const doc: SceneDocument = {
  read: 'Read it', hear: 'Hear it', url: 'https://www.loc.gov/a.html', clip: 'doc.m4a', text: 'Four score.',
  from: 1000, until: 5000, row: 'r',
};

test('a document shows inside its window only', () => {
  assert.ok(!docShown(doc, 999));
  assert.ok(docShown(doc, 1000));
  assert.ok(docShown(doc, 4999));
  assert.ok(!docShown(doc, 5000));
  assert.ok(!docShown(undefined, 2000));
});

test('only a clean https link is offered', () => {
  assert.equal(docLink(doc), doc.url);
  assert.equal(docLink({ ...doc, url: 'http://www.loc.gov/a.html' }), null);
  assert.equal(docLink({ ...doc, url: 'https://www.loc.gov/a b.html' }), null);
  assert.equal(docLink({ ...doc, url: 'not a link' }), null);
  assert.equal(docLink(undefined), null);
});

test('a reading plays only when the manifest recorded the same text', () => {
  const manifest = { 'doc.m4a': { ms: 1000, textHash: 'abc' } };
  assert.ok(docHearable(doc, manifest, 'abc'));
  assert.ok(!docHearable(doc, manifest, 'abd'));
  assert.ok(!docHearable({ ...doc, clip: 'other.m4a' }, manifest, 'abc'));
  assert.ok(!docHearable(doc, null, 'abc'));
  assert.ok(!docHearable(doc, manifest, null));
});

test("Gettysburg's Address shows while the Address is quoted, and its reading matches its text", async () => {
  const root = new URL('../../../../../', import.meta.url);
  const sc = JSON.parse(readFileSync(new URL('data/scenes/gettysburg-1863/scene.json', root), 'utf8')) as Scene;
  const manifest = JSON.parse(readFileSync(new URL('web/public/scenes/gettysburg-1863/audio.json', root), 'utf8'));
  const ch = sc.chapters.find((c) => c.id === 'cemetery')!;
  const d = ch.document!;
  const quoted = ch.sentences.filter((s) => s.text.includes('Four score') || s.text.includes('shall not perish'));
  assert.equal(quoted.length, 2);
  for (const s of quoted) assert.ok(docShown(d, s.at), `the link is not up when "${s.text.slice(0, 20)}" starts`);
  assert.equal(docLink(d), d.url);
  const { createHash } = await import('node:crypto');
  assert.ok(docHearable(d, manifest, createHash('sha256').update(d.text).digest('hex')));
});
