export function tenantModelSelection(model) {
  if (typeof model !== 'string' || model.length > 128 || !/^[A-Za-z0-9_-]+(?:[./-][A-Za-z0-9_-]+)*$/u.test(model)) {
    throw new Error('Expected an explicit, valid tenant model ID')
  }
  // This DSH provider is the DeepSeek API protocol adapter. The upstream
  // endpoint and the model identifier are configured separately per tenant.
  return { provider: 'deepseek-official', model }
}

export function tenantModelOverlay(model) {
  if (model === undefined) return [] // Non-tenant preview retains its existing profile.
  const selection = tenantModelSelection(model)
  return ['- id: agent-default-model', '  config:',
    `    provider: ${selection.provider}`, `    model: ${JSON.stringify(selection.model)}`,
    // For non-official endpoints this pinned adapter uses its configured catalog, not upstream discovery.
    '- id: llm-deepseek', '  config:', '    models:',
    `      - id: ${JSON.stringify(selection.model)}`]
}
