# Sinccy 的个人主页

[打开主页](https://sin-58.github.io/) · [卷积演示](https://sin-58.github.io/#convolution) · [RC 滤波器](https://sin-58.github.io/#filter)

网站由 Astro 静态生成，包含项目、学习笔记与联系方式。顶栏可切换日景和夜景，选择会保存在当前浏览器。字体、插画和交互脚本都随网站发布。

## 在本地修改

使用 Node.js 24 和 npm。首次运行先在仓库根目录执行以下命令。

```sh
npm ci
npm run dev
```

打开终端显示的本地地址。保存文件后即可在浏览器中查看效果。

| 想修改的内容 | 文件 |
| --- | --- |
| 昵称、介绍、邮箱和项目列表 | `src/data/site.ts` |
| 文章 | `src/notes/*.md` |
| 项目详情、导航和页面结构 | `src/pages/index.astro` |
| 卷积与 RC 实验 | `src/components/Lab.astro` |
| 颜色、字体和响应式布局 | `src/styles/main.css` |
| 主题、菜单和弹窗 | `src/client.ts` |
| 插画与猫咪图标 | `public/images/` 和 `public/cat.svg` |

## 写一篇笔记

在 `src/notes/` 新增一个文件，例如 `sampling.md`。文件名会成为网址中的片段，建议使用简短英文，避免与已有项目或导航名称重复。`order` 越大越靠前。

```markdown
---
title: 一次采样实验
category: 信号与系统
order: 4
---

这里写正文。
```

已有笔记的文件名还用于项目之间的跳转。重命名时，一并修改 `src/data/site.ts` 中的 `note` 字段。

## 检查、发布与回退

- `npm run check` 检查类型。用 `npm run build` 生成静态文件，再执行 `npm run preview` 预览。
- `npm run offline` 另生成可双击浏览的 `dist/offline.html`，无需服务器。
- 推送到 `main` 后，GitHub Actions 会自动构建并发布 `dist/`。可在 [Actions](https://github.com/Sin-58/Sin-58.github.io/actions) 查看进度。仓库的 Pages 发布源为 GitHub Actions。
- 若要撤回一次普通源码修改，可在本地执行 `git revert 提交号` 后推送。也可以在 Actions 中重新运行此前成功的部署。迁移前的静态版保存在 [c012798](https://github.com/Sin-58/Sin-58.github.io/tree/c012798d55753d64e2622a082d36def55b2649b2)，如需完整恢复旧版，应同时恢复原有的 `main` 分支根目录发布设置。

## 素材

项目封面与海边日夜风景为生成的像素插画。项目封面用于示意。Pixelify Sans 的字体授权见 [SIL OFL 1.1](public/Pixelify-Sans-OFL.txt)。
