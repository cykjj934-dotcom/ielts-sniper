# IELTS-Sniper V2 · 雅思极速词感机

IELTS-Sniper 是一款在浏览器里运行的本地雅思词汇训练工具。它把词义回忆、英美音辨听和例句练习放在同一张卡片上，根据答题结果和反应时间安排后续复习。默认首页是极速词卡，打开即可刷词。

## 你可以用它做什么

- **刷词与复习**。词库收录 7,298 个词条，包含中文释义、英美音标、例句、搭配与词族。FSRS 安排到期复习，BKT 根据作答更新掌握度。
- **听词与听例句**。切换英音和美音，调节语速，或开启盲听模式。词条发音、例句语音和场景插画可作为本地资源包安装。
- **查词与看进度**。用中英文检索词条，查看各主题的掌握情况。支持撤销上一条评分和恢复被排除的词。
- **扩展练习**。源码提供分技能复习、长难句分析、材料采词、错题诊断和 Anki TSV 导出接口。基础训练无需模型 API，学习记录保存在本地 SQLite 数据库。

词库用于备考练习，与 IELTS 考试主办方无关联。例句、插画和合成语音的来源与授权见 [内容授权](CONTENT_LICENSE.md)。

## 从源码运行

已在 macOS arm64 和 Node.js 24 上验证。安装依赖和下载资源需要联网。完成后，基础刷词可在本机离线进行。

```bash
git clone https://github.com/cykjj934-dotcom/ielts-sniper.git
cd ielts-sniper
npm ci
```

要启用预制发音和插画，从 [v2.0.0 Release](https://github.com/cykjj934-dotcom/ielts-sniper/releases/tag/v2.0.0) 下载 `IELTS-Sniper-v2.0.0-Atlas-Media.zip`。在仓库根目录解压，让文件落在 `public/atlas/`，再启动应用。Release 同时提供 SHA-256 校验文件。

```bash
npm run build
npm start
```

打开 [http://127.0.0.1:3000](http://127.0.0.1:3000)。用空格翻卡，按 1–4 评分。首次加载会创建 `data/ielts-sniper.db` 并填充初始词库。如需使用独立数据库，可设置 `IELTS_SNIPER_DB_PATH`。媒体包包含词条和例句语音与插画。界面提示音和环境音不在该包内。

## 开发与测试

项目使用 Next.js、React、TypeScript 和 SQLite。词卡首页在 `src/components/BlitzArenaView.tsx`，复习与掌握度逻辑在 `src/lib/`，内置词库在 `src/data/`。

```bash
npm run typecheck
npm run build
```

`npm run verify` 需要一个单独运行的构建版服务。通过 `SNIPER_URL` 指向使用空测试数据库的实例，测试会写入练习数据并额外使用本机 3098 端口验证旧版数据库迁移。

代码采用 [MIT License](LICENSE)。词库与多媒体资源见 [内容授权](CONTENT_LICENSE.md)。
