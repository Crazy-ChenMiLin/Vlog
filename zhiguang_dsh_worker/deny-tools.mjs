// Independent defense in depth: even a tool accidentally registered by an
// upstream profile change must never execute in this worker.
export const inject = ['tools'];

export function apply(ctx) {
  ctx.effect(() => ctx.tools.guard(() => 'Tools are disabled in the Zhiguang workspace.'), 'zhiguang: deny all tools');
}
