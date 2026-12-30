# Sinccy 的个人主页

[首页](https://sin-58.github.io/) · [项目](https://sin-58.github.io/projects/) · [笔记](https://sin-58.github.io/notes/)

网站由 Astro 静态生成。首页和两个栏目都有独立网址，每个项目和每篇笔记也有自己的详情页。顶栏可切换日景和夜景。

## 添加项目或笔记

在 `src/projects/` 或 `src/notes/` 中添加一个 Markdown 文件，页面会自动列出新条目。以 `src/notes/first-note.md` 为例，发布后可通过 `/notes/first-note/` 直接访问。

```markdown
---
title: 标题
summary: 一句话简介
order: 1
---

这里写正文。
```

只需填写标题和正文。可选的 `order` 数值越大，条目越靠前。文件名决定网址，建议用小写英文字母、数字和连字符。删除所有条目后，栏目入口仍会保留。

## 本地开发

使用 Node.js 24 和 npm。在仓库根目录依次执行 `npm ci` 和 `npm run dev`，访问终端显示的本地地址。

| 修改内容 | 文件 |
| --- | --- |
| 昵称、介绍、邮箱与栏目设置 | `src/data/site.ts` |
| 首页 | `src/pages/index.astro` |
| 栏目与详情页 | `src/pages/[section]/[...slug].astro` |
| 顶部导航与页脚 | `src/layouts/Page.astro` |
| 颜色、字体和响应式布局 | `src/styles/main.css` |
| 主题、菜单与复制邮箱 | `src/client.ts` |
| 插画与猫咪图标 | `public/images/` 和 `public/cat.svg` |

## 检查、发布与回退

- `npm run check` 检查类型。用 `npm run build` 生成静态文件，再执行 `npm run preview` 预览。
- `npm run offline` 生成离线首页 `dist/offline.html` 和子页面目录 `dist/offline-pages/`，请将二者放在一起。
- 推送到 `main` 后，GitHub Actions 会自动构建并发布 `dist/`。可在 [Actions](https://github.com/Sin-58/Sin-58.github.io/actions) 查看进度。仓库的 Pages 发布源为 GitHub Actions。
- 若要撤回一次普通源码修改，可在本地执行 `git revert 提交号` 后推送。也可以在 Actions 中重新运行此前成功的部署。迁移前的静态版保存在 [c012798](https://github.com/Sin-58/Sin-58.github.io/tree/c012798d55753d64e2622a082d36def55b2649b2)，如需完整恢复旧版，应同时恢复原有的 `main` 分支根目录发布设置。

## 素材

海边日夜风景为生成的像素插画。Pixelify Sans 的字体授权见 [SIL OFL 1.1](public/Pixelify-Sans-OFL.txt)。
