window.__ModuleLoader__.load({
  id: '@local/zhiguang-user-ui',
  factory(require) {
    const { createElement: h } = require('react');
    const locale = 'zhiguangUserUi';
    const title = {
      zh: { brand: '知光 · 我的 Agent' },
      en: { brand: 'Zhiguang · My Agent' },
    };

    function Mark({ owner, size, className }) {
      const edge = owner?.size ?? size ?? 24;
      return h('svg', {
        width: edge, height: edge, viewBox: '0 0 36 36',
        className: owner?.className ?? className,
        'aria-hidden': true, focusable: 'false',
      },
      h('path', { fill: '#b66037', d: 'M18 2.5 20.4 12.2 29.1 6.9 23.8 15.6 33.5 18 23.8 20.4 29.1 29.1 20.4 23.8 18 33.5 15.6 23.8 6.9 29.1 12.2 20.4 2.5 18 12.2 15.6 6.9 6.9 15.6 12.2Z' }),
      h('circle', { fill: '#fff5df', cx: 18, cy: 18, r: 3.1 }));
    }

    function Brand({ t }) {
      const label = t('brand');
      return h('span', {
        title: label,
        style: { display: 'block', minInlineSize: 0, overflow: 'hidden', textOverflow: 'ellipsis', fontWeight: 600, whiteSpace: 'nowrap' },
      }, label);
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(locale, title), 'zhiguang: labels');
        ctx.slots.inject('sidebar.brand.mark', () => ctx.slots.register({ name: 'sidebar.brand.mark' }, Mark));
        ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register({ name: 'sidebar.brand.name', locale }, Brand));
        ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({ name: 'conversation.hero.brand.mark' }, Mark));
      },
    };
  },
});
