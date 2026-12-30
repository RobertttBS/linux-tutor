'use strict';

const assert = require('node:assert/strict');
const path = require('node:path');
const { stateAt, frameAt } = require('../assets/player.js');
const { validate, page } = require('./lib.js');

let checks = 0;
function check(name, fn) {
  fn();
  checks++;
}

function baseSpec() {
  return {
    title: 'Test title',
    alt: 'Test alt sentence.',
    width: 480,
    height: 240,
    legend: 'Plain legend',
    code: { cite: 'kernel/test.c', lines: ['int a = 1;', 'int b = 2;'] },
    items: {
      A: { shape: 'box', x: 100, y: 120, w: 120, h: 48, label: 'A', sub: 'v1', tone: 'plain' },
      B: { shape: 'circle', x: 320, y: 120, r: 28, label: 'B', tone: 'ok' },
    },
    edges: {
      'A-B': { from: 'A', to: 'B', label: 'ptr' },
    },
    hidden: ['B'],
    steps: [
      { say: 'Initial step.', line: 0, hot: ['A'] },
      { say: 'Show B and move A.', line: 1, show: ['B'], set: { A: { x: 140, sub: 'v2', tone: 'accent' } }, hot: ['A-B'] },
      { say: 'Hide A.', hide: ['A'], set: { B: { x: 360 } } },
    ],
  };
}

check('validate accepts valid inline spec', () => {
  assert.deepEqual(validate(baseSpec()), []);
});

check('validate accepts all example specs', () => {
  for (const f of ['fork-cow.js', 'rbtree-rotate.js', 'rcu-grace-period.js']) {
    const spec = require(path.join(__dirname, '..', 'examples', f));
    assert.deepEqual(validate(spec), [], `${f} should be valid`);
  }
});

check('stateAt hides edge when an endpoint is hidden', () => {
  const s0 = stateAt(baseSpec(), 0);
  assert.equal(s0.items.A.visible, true);
  assert.equal(s0.items.B.visible, false);
  assert.equal(s0.edges['A-B'].visible, false);
});

check('stateAt accumulates set and show across steps', () => {
  const spec = baseSpec();
  const s1 = stateAt(spec, 1);
  assert.equal(s1.items.A.x, 140);
  assert.equal(s1.items.A.sub, 'v2');
  assert.equal(s1.items.A.tone, 'accent');
  assert.equal(s1.items.B.visible, true);
  assert.equal(s1.edges['A-B'].visible, true);

  const s2 = stateAt(spec, 2);
  assert.equal(s2.items.A.x, 140);
  assert.equal(s2.items.A.sub, 'v2');
  assert.equal(s2.items.A.visible, false);
  assert.equal(s2.items.B.x, 360);
  assert.equal(s2.edges['A-B'].visible, false);
});

check('stateAt does not accumulate hot', () => {
  const spec = baseSpec();
  assert.deepEqual(stateAt(spec, 0).hot, ['A']);
  assert.deepEqual(stateAt(spec, 1).hot, ['A-B']);
  assert.deepEqual(stateAt(spec, 2).hot, []);
});

check('frameAt midpoint interpolates numbers and switches strings halfway', () => {
  const spec = baseSpec();
  const fMid = frameAt(spec, 0.5);
  assert.equal(fMid.k, 0.5);
  assert.equal(fMid.items.A.x, 120);
  assert.equal(fMid.items.B.opacity, 0.5);
  assert.equal(fMid.edges['A-B'].opacity, 0.5);
  assert.equal(fMid.items.A.sub, 'v2');
  assert.equal(fMid.items.A.tone, 'accent');
  assert.equal(fMid.edges['A-B'].hot, true);

  const fLow = frameAt(spec, 0.49);
  assert.equal(fLow.items.A.sub, 'v1');
  assert.equal(fLow.items.A.tone, 'plain');
  assert.equal(fLow.items.A.hot, true);
  assert.equal(fLow.edges['A-B'].hot, false);
});

check('frameAt integer t matches stateAt', () => {
  const spec = baseSpec();
  const f1 = frameAt(spec, 1);
  const s1 = stateAt(spec, 1);
  assert.equal(f1.items.A.x, s1.items.A.x);
  assert.equal(f1.items.B.opacity, 1);
  assert.equal(f1.line, 1);
  assert.deepEqual(f1.hot, ['A-B']);
});

// >= 10 distinct validate() error cases
check('validate catches missing required fields', () => {
  const s = baseSpec();
  delete s.title;
  delete s.alt;
  assert.ok(validate(s).some((e) => e.includes('title')));
  assert.ok(validate(s).some((e) => e.includes('alt')));
});

check('validate catches width out of 360-760', () => {
  const s = baseSpec();
  s.width = 900;
  assert.ok(validate(s).some((e) => e.includes('width')));
});

check('validate catches unknown fields at multiple levels', () => {
  const s = baseSpec();
  s.extra = 1;
  s.items.A.bogus = true;
  s.steps[0].oops = 'x';
  s.steps[1].set.A.nope = 1;
  const e = validate(s);
  assert.ok(e.some((m) => m.includes('unknown field "extra"')));
  assert.ok(e.some((m) => m.includes('unknown field "bogus"')));
  assert.ok(e.some((m) => m.includes('unknown field "oops"')));
  assert.ok(e.some((m) => m.includes('unknown field "nope"')));
});

check('validate catches unknown ids in edges/set/show/hide/hot/hidden', () => {
  const s = baseSpec();
  s.edges.bad = { from: 'NO1', to: 'NO2' };
  s.hidden.push('NO3');
  s.steps[0].hot.push('NO4');
  s.steps[1].show.push('NO5');
  s.steps[1].hide = ['NO6'];
  s.steps[1].set.NO7 = { x: 10 };
  const e = validate(s).join('\n');
  for (const id of ['NO1', 'NO2', 'NO3', 'NO4', 'NO5', 'NO6', 'NO7']) {
    assert.ok(e.includes(id), `expected error mentioning ${id}`);
  }
});

check('validate catches line out of range', () => {
  const s = baseSpec();
  s.steps[0].line = 5;
  assert.ok(validate(s).some((e) => e.includes('out of range')));
});

check('validate catches invalid step count', () => {
  const s1 = baseSpec();
  s1.steps = [s1.steps[0]];
  assert.ok(validate(s1).some((e) => e.includes('2–8')));
  const s9 = baseSpec();
  s9.steps = Array.from({ length: 9 }, (_, i) => ({ say: `s${i}` }));
  assert.ok(validate(s9).some((e) => e.includes('2–8')));
});

check('validate catches say > 90 characters', () => {
  const s = baseSpec();
  s.steps[0].say = 'x'.repeat(91);
  assert.ok(validate(s).some((e) => e.includes('90 characters')));
});

check('validate catches missing code.cite', () => {
  const s = baseSpec();
  delete s.code.cite;
  assert.ok(validate(s).some((e) => e.includes('code.cite')));
});

check('validate catches non-JSON data', () => {
  const s = baseSpec();
  s.steps[0].set = { A: { x: NaN } };
  assert.ok(validate(s).some((e) => e.includes('non-finite')));
  const s2 = baseSpec();
  s2.items.A.label = () => 'hi';
  assert.ok(validate(s2).some((e) => e.includes('function')));
});

check('validate catches item outside viewBox in accumulated step', () => {
  const s = baseSpec();
  s.steps[2].set.B = { x: 470 }; // B radius 28 -> right 498 > 480
  assert.ok(validate(s).some((e) => e.includes('step 2') && e.includes('"B"') && e.includes('viewBox')));
});

check('validate catches label overflow in box and circle in accumulated step', () => {
  const s = baseSpec();
  s.steps[1].set.A = { label: '非常非常長的一段盒內文字' };
  s.steps[2].set.B = { sub: 'longcircletext' };
  const errs = validate(s);
  assert.ok(errs.some((e) => e.includes('step 1') && e.includes('"A"') && e.includes('overflows')));
  assert.ok(errs.some((e) => e.includes('step 2') && e.includes('"B"') && e.includes('overflows')));
});

check('page() escapes </script> and <b>', () => {
  const s = baseSpec();
  s.title = 'T </script><b>x</b>';
  s.steps[0].say = 'hi </script> <b>bold</b>';
  const html = page(s);
  assert.ok(html.includes('<html lang="zh-Hant">'));
  assert.ok(html.includes('name="viewport"'));
  assert.ok(html.includes('window.__fig=AnimFigure.mount'));
  const scriptMatch = html.match(/window\.__fig=AnimFigure\.mount\([^,]+,(.*)\);<\/script>/s);
  assert.ok(scriptMatch, 'mount call should be present');
  const embedded = scriptMatch[1];
  assert.ok(!embedded.includes('</script>'), 'raw </script> must not appear in embedded JSON');
  assert.ok(!embedded.includes('<b>'), 'raw <b> must not appear in embedded JSON');
  assert.ok(html.includes('&lt;b&gt;x&lt;/b&gt;'), 'title must be HTML-escaped');
  const parsed = JSON.parse(embedded);
  assert.equal(parsed.steps[0].say, 'hi </script> <b>bold</b>');
});

console.log(`ok: ${checks} checks passed`);
