const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '..', 'src', 'panel.jsx'), 'utf8');

function objectLiteral(name) {
  const marker = `const ${name} = {`;
  const start = source.indexOf(marker);
  assert.ok(start >= 0, `${name} found in panel.jsx`);
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1;
    else if (source[i] === '}') {
      depth -= 1;
      if (depth === 0) return Function(`return (${source.slice(open, i + 1)})`)();
    }
  }
  throw new Error(`${name} is not closed`);
}

test('the ticket panel imports its UI Kit components from @forge/react', () => {
  const block = source.slice(source.indexOf("import ForgeReconciler"), source.indexOf("} from '@forge/react'"));
  for (const name of ['Button', 'Heading', 'Inline', 'Link', 'Lozenge', 'SectionMessage', 'Spinner', 'Stack', 'Text']) {
    assert.match(block, new RegExp(`\\b${name}\\b`), `${name} imported`);
  }
  assert.match(source, /import \{ invoke, router \} from '@forge\/bridge';/);
  assert.doesNotMatch(source, /<(div|span|button|h1|h2|h3|p)\b/, 'uses UI Kit components, not raw HTML');
});

test('the panel status lozenges match dashboard/src/lozenge.ts', () => {
  assert.deepEqual(objectLiteral('RUN_LOZENGES'), {
    running: { appearance: 'inprogress', text: 'In progress' },
    waiting: { appearance: 'new', text: 'Waiting for you' },
    blocked: { appearance: 'moved', text: 'Blocked' },
    done: { appearance: 'success', text: 'Done' },
    stopped: { appearance: 'default', text: 'Stopped' },
    failed: { appearance: 'removed', text: 'Failed' },
    undone: { appearance: 'removed', text: 'Undone' },
  });
  assert.deepEqual(objectLiteral('VERDICT_LOZENGES'), {
    passed: { appearance: 'success', text: 'Passed' },
    failed: { appearance: 'removed', text: 'Failed' },
    not_proven: { appearance: 'moved', text: 'Not proven' },
  });
  assert.match(source, /<Lozenge appearance=\{status\.appearance\}>\{status\.text\}<\/Lozenge>/);
});

test('the panel uses small headings, Inline/Stack spacing and one primary Open Durga button', () => {
  assert.match(source, /<Heading size="small">/);
  assert.match(source, /<Stack space="space\./);
  assert.match(source, /<Inline space="space\./);
  assert.equal((source.match(/appearance="primary"/g) || []).length, 1);
  assert.match(source, /<Button\s+appearance="primary"[\s\S]*?Open Durga[\s\S]*?<\/Button>/);
  assert.match(source, /moduleKey: DURGA_MODULE_KEY/);
});
