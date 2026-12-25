import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { BootSplash } from '../../components/BootSplash';
import { LEGACY_AUDIT_NOTICE, RETENTION_NOTICE } from './retention';
test('D6: legal notice is explicit and static/React splash use supplied logo', () => {
  assert.match(RETENTION_NOTICE,/FAIS s18.*5-year/);
  assert.match(RETENTION_NOTICE,/unknown hold status block/);
  assert.match(LEGACY_AUDIT_NOTICE,/remain read-only for audit integrity; POPIA legal review is required before production/);
  const html=fs.readFileSync('index.html','utf8');
  assert.match(html,/rel="icon" type="image\/png" href="\/brand\/claimtrace-favicon.png"/);
  assert.match(html,/src="\/brand\/claimtrace-logo.png"/);
  assert.match(renderToStaticMarkup(React.createElement(BootSplash)),/src="\/brand\/claimtrace-logo.png"/);
  for(const file of ['public/brand/claimtrace-logo.png','public/brand/claimtrace-favicon.png'])assert.equal(fs.readFileSync(file).subarray(1,4).toString(),'PNG');
});
