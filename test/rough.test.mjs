// Quick quote word matching (/quick in the notch), with real-style briefs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { roughPick } from '../src/rough.js';

const cat = JSON.parse(readFileSync(new URL('../data/catalogue.json', import.meta.url)));
const pick = text => Object.fromEntries(roughPick(text, cat).products.map(p => [p.id, p.count]));

test('Rebuild merch: counts add up per garment, print-ready files come with it', () => {
  assert.deepEqual(pick('X3 Mens t shirts\nX3 Womens t shirts\nx2 Hoodies\n\nFor Rebuild fitness\nShould take a day to do initial designs. Then we\'ll send them out for feedback'),
    { tee: 6, hoodie: 2, 'print-ready': 1 });
});

test('a motion brief is not a logo job', () => {
  assert.deepEqual(pick('Animated logo sting and 3 social cutdowns'), { 'logo-animation': 1, cutdown: 3 });
  assert.deepEqual(pick('Logo animation for the new identity'), { 'logo-animation': 1, 'logo-suite': 1 });
});

test('Boon signage: signs, cart panels, mesh banners', () => {
  assert.deepEqual(pick('Café signs, coffee cart panels and two mesh banners for the summer'),
    { sign: 1, banner: 2, 'cart-panels': 1, 'print-ready': 1 });
  assert.deepEqual(pick('New board menus x4 and a 3000x940mm mesh banner'), { 'board-menu': 4, banner: 1, 'print-ready': 1 });
});

test('a rebrand with a site and social templates', () => {
  assert.deepEqual(pick('Full rebrand for a coffee roaster: new logo and guidelines, a 5 page website and 12 Instagram templates'),
    { 'logo-suite': 1, 'brand-guidelines': 1, 'social-template': 12, 'web-page': 5, 'website-build': 1 });
});

test('Papa Salt style: ad films with end cards', () => {
  assert.deepEqual(pick('Sainsbury\'s Nectar: 2 ad films in 1x1 and 9x16, each with an end card'), { 'end-card': 1, 'ad-film': 2 });
});

test('phrases that mean something else are ignored', () => {
  assert.deepEqual(pick('Merch using our logo: tees and a tote'), { tee: 1, tote: 1, 'print-ready': 1 });
  assert.deepEqual(pick('Please sign off the shopfront fascia'), { shopfront: 1, 'print-ready': 1 });
  assert.deepEqual(pick('Five social posts, photos supplied, on-brand'), { 'social-post': 5 });
});

test('a deck counts once, however many slides', () => {
  assert.deepEqual(pick('A pitch deck, about 10 slides'), { 'pitch-deck': 1 });
  assert.deepEqual(pick('Drop the content into 12 slides'), { slide: 12 });
});

test('rush from the deadline words', () => {
  assert.equal(roughPick('Need a logo ASAP', cat).rush, true);
  assert.equal(roughPick('Need a logo by March', cat).rush, false);
});

test('nothing recognisable gives nothing', () => {
  assert.deepEqual(roughPick('Hello, can we have a chat?', cat).products, []);
});
