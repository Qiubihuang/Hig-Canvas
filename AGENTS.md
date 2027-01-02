# Hig 影片项目

普通画布的存储、定位、导出、清理与迁移先读[普通画布存储](docs/普通画布存储.md)。用 `readState` 读取完整项目，用 `resolveMediaPath` 解析逻辑地址。保留原件及地址映射，不手工搬移哈希文件。

制片 2.0 项目优先走引用归档。先用 hig_archive_guide 核对实时规范，制片工具 hig-plan 生成 exchange，先 dryRun 再提交。仅纳入采用版本、真实输入及重要同系历史，排除纯测试。保留原件，禁止靠删除副本修正索引。修改关联与收件时一并运行 `node --test server/film-exchange.test.mjs`。

处理影片归档、项目文件、画布排布或归档接口时，先阅读 [影片项目归档规范](docs/影片项目归档.md)。通过 Hig MCP 查询项目并追加交付。保持素材来源、生成模型、后期关系和审批状态可追溯。不要将测试定稿当成正式交付。改动归档逻辑后运行 `node --test server/film-archive.test.mjs web/scripts/production.test.mjs` 和 `npm run build`。
