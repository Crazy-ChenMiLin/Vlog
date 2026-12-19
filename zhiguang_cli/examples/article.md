# 用 zg 发布第一篇文章

这是 `zhiguang_cli` 的示例文章。可以用它先看一眼发布计划：

```bash
zg publish examples/article.md --dry-run
```

正式发布：

```bash
zg publish examples/article.md --tags "CLI,知光" --visible public
```

不传 `--title` 时，上面的 `# 用 zg 发布第一篇文章` 会被当作标题，并从正文里移除。
