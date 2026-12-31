# Sinccy 的个人主页

[首页](https://sin-58.github.io/) · [项目](https://sin-58.github.io/projects/) · [笔记](https://sin-58.github.io/notes/) · [日记](https://sin-58.github.io/blog/) · [登录](https://sin-58.github.io/blog/login/)

网站由 Astro 构建并发布到 GitHub Pages。Project、Note 和 Blog 各有独立网址，点进条目即可读到全文。顶栏可切换日间和夜间模式。

点击顶栏的音符播放背景音乐，再点一次暂停。首次打开网页时不会自动播放。在同一标签页切换栏目会尝试续播，若浏览器拦截，点击音符即可继续。要更换音乐，直接用有权公开播放的 MP3 替换 `public/music/starlight.mp3`。

## 写日记

在账号页通过已开通的邮箱申请登录链接，用申请时的浏览器打开邮件里的链接。首次登录后建议在「我的账号」设置日记密码，方便跨设备登录。忘记密码可以重新申请登录链接。

作者在 Blog 选择日期，点击「写日记」即可添加正文和图片。新日记默认仅自己可见。保存时可选择「指定读者」并填写已开通账号的邮箱，也可以选「凭密码阅读」让朋友免注册阅读，或选「所有人」公开。分享链接不改变阅读权限。点开已保存的日记可以重新编辑、修改读者或删除。

选择「凭密码阅读」后，自设 8 至 64 个字符的独立阅读密码，或点击「随机生成」。作者可在日记详情页点击「查看阅读密码」并复制，或在编辑页查看已保存的密码。请将链接和密码分开发给朋友。编辑时留空会保留原密码。早期日记的密码仍有效，重新输入并保存一次后即可查看。

日记、照片和读者名单存放在 Supabase 中，不参与构建。图片先在浏览器中缩小并转为 WebP，最长边 2400 像素，每篇最多 12 张。完整的权限说明和配置方法见 [日记服务](supabase/README.md)。

## 留言板和评论

从顶栏进入「留言板」或打开一篇可阅读的日记，填写昵称和内容即可提交。昵称最多 24 个字符，正文最多 500 个字符。日记评论只在对应文章下展示，访客需先取得这篇日记的阅读权限。

用作者账号登录后，在「留言板 → 全部待审」集中处理留言和评论，也可以在一篇日记下选择「本篇待审」。点「通过审核」后才会向相应读者展示。回复不会自动通过审核。「撤回」会把内容移回待审列表，「删除」经确认后连同回复一起移除。

本地未配置 Supabase 时只能预览页面布局。启用留言服务前请阅读[数据库说明](supabase/README.md#留言与评论)。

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
| 登录、读写、日历与日记样式 | `src/blog/` 和 `src/pages/blog/` |
| 图片和头像 | `public/images/` |

## 检查、发布与回退

- `npm run check` 检查类型。用 `npm run build` 生成静态文件，再执行 `npm run preview` 预览。
- `npm run offline` 生成离线首页 `dist/offline.html` 和子页面目录 `dist/offline-pages/`，请将二者放在一起。离线包中的日记与账号入口会打开在线页面。
- 推送到 `main` 后，GitHub Actions 会自动构建并发布 `dist/`。可在 [Actions](https://github.com/Sin-58/Sin-58.github.io/actions) 查看进度。仓库的 Pages 发布源为 GitHub Actions。
- 若要撤回一次普通源码修改，可在本地执行 `git revert 提交号` 后推送。也可以在 Actions 中重新运行此前成功的部署。迁移前的静态版保存在 [c012798](https://github.com/Sin-58/Sin-58.github.io/tree/c012798d55753d64e2622a082d36def55b2649b2)，如需完整恢复旧版，应同时恢复原有的 `main` 分支根目录发布设置。

## 素材

布局参考 [twj-ink](https://twj-ink.github.io/) 与 [namic00](https://namic00.github.io/tags/C-C/)。星空湖面横幅来自后者的[背景图](https://pic.imgdb.cn/item/618cf31c2ab3f51d9173a91e.jpg)，已裁切展示并转为 WebP。猫咪头像、工作台、海边笔记本和列车配图为生成插画。Lora 的字体授权见 [SIL OFL 1.1](public/Lora-OFL.txt)。
