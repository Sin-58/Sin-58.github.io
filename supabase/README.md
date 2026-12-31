# Blog 日记服务

GitHub Pages 只托管站点文件。日记、读者名单和照片留在独立的 Supabase 项目中。仓库内保留迁移模板和图片读取函数。不要提交真实的配置脚本、管理令牌、数据库密码或私密内容。

## 首次配置

以下步骤只需在新项目中执行一次。若项目已有 `public.diary_posts` 和 `diary_private`，请保留现有配置，不要重新运行首次迁移。

1. 在 Supabase 的 Authentication 设置中启用 Email 和 **Confirm email**，保持邮箱验证开启。关闭开放注册，站点地址设为 `https://sin-58.github.io/blog/login/`，保留默认的邮件登录链接模板。由管理后台手动创建用户时，应先核实邮箱归属。若需要给项目团队以外的邮箱发信，请按照 [Supabase 邮件说明](https://supabase.com/docs/guides/auth/auth-smtp) 配置 SMTP。
2. 通过 Storage 的管理界面或 API 创建私有桶 `diary-images`。关闭 Public，设置文件大小上限 5 MiB（5242880 字节），MIME 类型仅允许 `image/webp`。不要添加全桶公开下载、列出或覆盖文件的策略。
3. 在 SQL Editor 中粘贴 [迁移模板](migrations/202612300001_diary.sql)，将唯一的 `__DIARY_OWNER_EMAIL__` 换成作者邮箱。保留单引号。如果邮箱中有单引号，请将其写成两个连续单引号。运行整份脚本，勿将替换后的内容保存进公开仓库。模板保留占位符时会校验失败并回滚。完成第一份迁移后再运行[阅读密码迁移](migrations/202612300002_read_password.sql)。原有项目升级时只需执行尚未应用的第二份迁移并重新部署图片函数。
4. 在 Data API 中公开 `public` 即可。请勿将 `diary_private` 加入公开架构。浏览器连接只使用项目 URL 和可发布密钥。作者首次验证指定邮箱后，数据库会绑定对应用户的永久 ID。指定邮箱若已验证，迁移时就会绑定。

5. 从仓库根目录执行 `supabase functions deploy diary-image --remote=项目编号 --use-api`。函数允许无登录会话的访问者查看公开文章附图。它通过 Data API 检查每一张图片的访问权限。部署时请保留 [config.toml](config.toml) 的函数设置。更改函数需要单独部署。
6. GitHub 仓库的 Settings → Secrets and variables → Actions → Variables 中配置 `PUBLIC_SUPABASE_URL`、`PUBLIC_SUPABASE_PUBLISHABLE_KEY`，然后重新运行发布工作流。后者必须是 `sb_publishable_` 开头的可发布密钥。本地开发时可将同名变量放入未纳入 Git 的 `.env.local`。管理密钥和服务端凭据不能进入浏览器。
7. 在 Authentication → Users 中开通指定邮箱的账号。首次登录选择「邮件链接」，在发起申请的同一浏览器中打开邮件。邮件链接有效期 10 分钟。之后可在账号页设置至少 10 个字符的日记密码。

## 开通指定读者

逐篇填写邮箱只负责授权，不会自动发邮件或创建用户。若对方尚未开通账号，在核实邮箱后从 Authentication → Users → Add user → Create new user 为对方创建独立的读者账号。设置随机初始密码，只为已核实的邮箱选中自动确认，用安全渠道单独交给本人。读者可用密码登录并在账号页更新密码。若需向非项目成员发登录链接，先配置自有 SMTP。请勿为阅读日记授予 Supabase 项目成员权限。

仅作者能创建、修改和删除日记。任何人注册其他账号都不能取得管理权限。作者账号删除后，同一邮箱重新注册的账号也不会自动获得权限。换号时需由项目管理员重新确认新账号并手动迁移绑定。

## 可见范围

| 范围 | 能读正文和所附图片的人 |
| --- | --- |
| 仅自己 | 作者 |
| 指定读者 | 作者和使用指定邮箱登录、已验证该邮箱的读者 |
| 凭密码阅读 | 作者及持有该篇链接并输入正确阅读密码的人，无需创建账号 |
| 公开 | 全部访客 |

### 单篇阅读密码

已启用单篇密码的项目，在 SQL Editor 单独执行一次[作者查看阅读密码迁移](migrations/202612310001_owner_read_password.sql)。新项目在前两份迁移完成后再执行本步。需要启用 [Supabase Vault](https://supabase.com/docs/guides/database/vault)。此步不需要重部署图片函数。请勿开放 `vault` 架构或删除、更改密钥 `diary_read_password_key_v1`，否则已加密的副本将无法解密。

选择「凭密码阅读」，设置独立密码或随机生成，保存日记并复制链接。链接里不含密码。任何拿到链接和密码的人都能阅读，请将两者分开发送。密码模式的日记只出现在作者的列表和日历中。好友刷新页面需重新输入密码。改回「仅自己」可收回后续访问。

服务器通过 `diary_save_password` 保存密码的加盐散列。升级后新输入的单篇密码还会保存一份由 Vault 密钥加密的副本。只有作者在详情或编辑页点击查看时，页面才向 `diary_owner_password` 发起请求。服务器检查作者身份、日记版本和可见范围。30 秒后或切到后台时隐藏并清空显示，已复制的内容仍会保留在剪贴板。数据库管理员也有能力解密，请勿复用登录密码。旧记录只有散列，重新输入原密码或设置新密码并保存一次后才能查看。编辑时留空保留原密码。切换到其他可见范围或删除文章会移除该篇的密码记录。

每篇连续输错 5 次后暂停 1 分钟。验证成功时 `diary_unlock` 仅返回该篇正文、元数据和 5 分钟有效的图片访问凭证。`diary-image` 使用 `diary_photo_allowed` 核对凭证、文章版本和图片归属。修改、撤回或删除日记都会使此前发出的图片凭证失效。已显示或被保存的副本无法远程收回。

### 指定读者

指定名单绑定邮箱。邮箱转交他人时，请及时从名单移除。保存时，正文、日期、图片列表及可见范围会一起更新。改回私密后，后续请求无法再读取原先共享的内容。已经下载、截图或复制的内容仍可能保存在读者设备上。

数据库向前端开放按权限筛选的 `public.diary_posts` 查询，普通客户端不能直接写表。`diary_save` 和 `diary_delete` 要求作者身份与当前版本号相匹配。读者名单独立存放，只有作者可以调用 `diary_readers` 读取。标题最多 160 字、正文最多 100000 字，每篇最多 12 张图，指定读者最多 50 个邮箱。

图片采用 `<文章 UUID>/<图片 UUID>.webp` 的路径。只有作者可以直接读取私有桶。页面向 `diary-image` 发送 POST 请求，函数使用请求者本人或匿名身份查询可见文章，确认图片属于该文章后才会在服务端取回文件。响应禁用缓存，避免 [Storage 缓存](https://supabase.com/docs/guides/storage/cdn/smart-cdn) 在撤回权限后继续向原读者提供图片。策略禁止列目录、签发下载链接、覆盖现有文件以及直接删除仍在使用的图片。若上传后中断保存，可能留下仅作者可读的未绑定对象。清理时请通过 Storage 删除，勿直接改写 `storage.objects`。本方案依赖服务端访问控制，Supabase 项目管理员仍有数据库管理权限。

## 验收

在站点仓库根目录使用 Node.js 24 执行以下命令。

```sh
npm --prefix supabase/tests install --ignore-scripts --package-lock=false
npm --prefix supabase/tests test
```

测试在内存 PostgreSQL 中运行同一份迁移，模拟 Auth、Storage 和 Vault 的接口，使用真实的 pgcrypto 加解密。测试会核对所有者绑定、名单保密、单篇密码升级与回看、公开与撤销、版本冲突和图片读写。它不访问真实项目，也不发送邮件。

上线后，用自己的账号发布一篇无敏感信息的试写并附一张测试图。在未登录窗口和经授权的独立读者账号中分别核对三种可见范围。改变权限后刷新页面，并再次验证图片下载。若项目已有其他 Storage 策略，需额外检查它们是否允许跨桶读取。

有关配置细节可查阅 [行级安全策略](https://supabase.com/docs/guides/database/postgres/row-level-security)、[文件权限](https://supabase.com/docs/guides/storage/security/permissions) 与 [Storage 辅助函数](https://supabase.com/docs/guides/storage/schema/helper-functions)。
