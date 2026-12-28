import assert from 'node:assert/strict'
import test from 'node:test'
import { tenantModelOverlay, tenantModelSelection } from '../src/tenant-model.mjs'

test('a tenant requires an explicit and bounded model ID', () => {
  for (const model of [undefined, '', 'model name', 'a//b', '..', 'a\nconfig:', '"quoted"', 'a'.repeat(129)]) {
    assert.throws(() => tenantModelSelection(model), /explicit, valid tenant model ID/u)
  }
  assert.deepEqual(tenantModelSelection('fixture-model/v1'), { provider: 'deepseek-official', model: 'fixture-model/v1' })
})

test('the overlay validates again and leaves non-tenant previews unchanged', () => {
  assert.deepEqual(tenantModelOverlay(undefined), [])
  assert.throws(() => tenantModelOverlay('bad model'), /explicit, valid tenant model ID/u)
  assert.deepEqual(tenantModelOverlay('fixture-model/v1'), ['- id: agent-default-model', '  config:',
    '    provider: deepseek-official', '    model: "fixture-model/v1"',
    '- id: llm-deepseek', '  config:', '    models:', '      - id: "fixture-model/v1"'])
})
