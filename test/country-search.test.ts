import assert from 'node:assert/strict';
import { test } from 'node:test';
import { COUNTRIES, searchCountries } from '../client/src/lib/countries.ts';

/**
 * The country list is 240 rows, so the search box is the only practical way
 * into it. These tests pin the ranking rather than the matching, because
 * matching is the easy half: a plain substring search finds India for "in",
 * it just offers Argentina first, and a picker that buries the one country
 * this console dials every day under "Argent-in-a" is no better than no
 * picker at all.
 */

const names = (query) => searchCountries(query).map((c) => c.name);

test('an empty search is the whole list, untouched', () => {
  assert.equal(searchCountries('').length, COUNTRIES.length);
  assert.equal(searchCountries('   ').length, COUNTRIES.length);
  assert.deepEqual(searchCountries('')[0], COUNTRIES[0]);
});

test('a name that starts with the query beats one that merely contains it', () => {
  const found = names('in');
  assert.deepEqual(found.slice(0, 2), ['India', 'Indonesia']);
  // Still found, just not first — this is the row that used to win.
  assert.ok(found.indexOf('Argentina') > found.indexOf('India'));
});

test('the code is searchable with or without its plus', () => {
  assert.deepEqual(names('65'), ['Singapore']);
  assert.deepEqual(names('+65'), ['Singapore']);
  assert.deepEqual(names('91')[0], 'India');
});

test('an exact calling code sorts above a longer one that starts the same', () => {
  const found = names('1');
  const exact = COUNTRIES.filter((c) => c.dial === '+1').map((c) => c.name);
  // Every +1 country comes before Anguilla, which is +1264.
  for (const name of exact) {
    assert.ok(
      found.indexOf(name) < found.indexOf('Anguilla'),
      `${name} (+1) should rank above Anguilla (+1264)`,
    );
  }
  assert.ok(exact.includes(found[0]), `expected a +1 country first, got ${found[0]}`);
});

test('the ISO code finds a country nobody wants to spell', () => {
  /* "Isr-ae-l" contains the query too, and should be offered — second. An
     exact ISO code is the more deliberate thing to have typed. */
  assert.equal(names('ae')[0], 'United Arab Emirates');
  assert.equal(names('AE')[0], 'United Arab Emirates');
  assert.ok(names('ae').includes('Israel'));
});

test('case and surrounding space do not matter', () => {
  assert.deepEqual(names('  SINGAPORE '), ['Singapore']);
  assert.deepEqual(names('sInGaPoRe'), ['Singapore']);
});

test('a query that matches nothing returns nothing, rather than everything', () => {
  assert.deepEqual(searchCountries('zzzzz'), []);
  assert.deepEqual(searchCountries('+99999'), []);
});
