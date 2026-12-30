# Hig画布

Windows 本地无限画布，macOS 支持处于测试阶段。项目和媒体保存在本机，生成由 Higgsfield 处理。无需安装 ComfyUI 或下载模型权重。

## macOS 测试版

1. 安装 Node.js 24 和 Git，在终端执行 `git clone --depth 1 --branch feature/macos https://github.com/Qiubihuang/Hig-Canvas.git`，进入 Hig-Canvas 目录。请勿跨系统复制 node_modules、runtime 或登录文件。
2. 双击“启动画布.command”。首次会安装依赖、下载 Higgsfield CLI 并构建界面。保留终端窗口，浏览器会打开本机 3196 端口。若脚本没有执行权限，在项目目录执行 `bash 启动画布.command`。
3. 双击“登录Higgsfield.command”完成授权。下载失败时重新运行“安装画布.command”。使用本地助手时打开 `assistant.command`。TRAE 需要另行安装 CLI。
4. 使用“关闭画布服务.command”停止服务。保存项目并等待任务完成后，可用 `update.command` 更新当前分支，测试分支不会自动切换到 main。

视频处理需要本机可用的 ffmpeg 和 ffprobe。Windows 整合包维护、书签唤醒及系统电源操作暂未适配。发布前请在真实 Mac 上检查首次启动、中文和带空格路径、授权、素材导入导出、生成、关闭及重开。

## Windows 首次使用

1. Windows x64 安装 [Git for Windows](https://git-scm.com/download/win) 和 [Node.js 24 LTS](https://nodejs.org/)，重新打开 PowerShell。私有仓库需要先接受 GitHub 邀请。
2. 在准备存放项目的目录执行以下命令，按提示登录有访问权限的 GitHub 账号。

```powershell
git -c http.version=HTTP/1.1 clone --depth 1 https://github.com/Qiubihuang/Hig-Canvas.git
cd Hig-Canvas
.\setup.cmd
```

3. 双击 **启动画布.cmd**，浏览器打开 http://127.0.0.1:3196 。保留服务窗口。在设置里连接自己的 Higgsfield 账号。生成会向云端发送提示词和引用素材，可能扣除账号积分。
4. 剪辑、转码等功能需要另备 FFmpeg 和 FFprobe，放入 `ffmpeg/bin/` 或加入 PATH。服务仅供本机使用，请勿对外开放。

## 参考素材复用

通过文件导入的图片和视频按文件内容去重。重命名不影响复用，重新编码后的文件会作为新素材处理。导入保存在本地，自动估价也可能触发首次上传。估价和生成按账号与工作区共用上传 ID，索引位于 server/data/hf-media。删除此索引不会删除云端文件，但下次会重新上传。请通过画布设置切换账号和工作区，若在外部 CLI 切换，请重启服务。

不会批量删除已有重复文件，也不会自动匹配启用前的云端上传。收到明确的素材失效错误且能定位素材时，仅重新上传对应文件并重试一次。遇到生成超时请先检查官网任务记录。

## Windows 更新

推荐在「设置 → 软件更新」点击「检查并更新」。请先保存其他标签页，等待任务完成。发现新版后将保存当前画布，打开更新窗口并重启服务，请保留新窗口。旧版本或更新失败时可手动操作。等待任务结束，保存并关闭服务窗口，双击 **update.cmd**，成功后重新启动画布。请使用 Git 克隆，ZIP 下载的目录无法直接更新。脚本仅在 main 分支且已跟踪文件无改动时快进合并，依赖未变会复用已安装的版本。网络失败可重试。若代码已更新但安装中断，重新运行 setup.cmd。

更新不会主动删除数据。请定期在停服时备份 `server/data/`、`data/`（如有）和自选素材目录。不要把整个工作目录发给别人。

## 网络慢或下载失败

- 首次安装需要访问 npm 和 GitHub Releases。CLI 下载超时后仍可在本机编辑，云端生成需要安装成功。
- 可从 [Higgsfield CLI v1.2.5](https://github.com/higgsfield-ai/cli/releases/tag/v1.2.5) 下载 Windows amd64 压缩包，核对 tools 锁定的官方包内 checksums.json，解压 hf.exe 到项目根目录后重启。根目录版本优先，需自行更新。
- 素材广场和编辑器共用预览。优先使用 web/public/direction 中已有的文件，缺少时由服务按需匿名请求 LibTV 静态资源，缓存在 server/data/direction-cache。成功缓存后离线可用。首次访问需联网，链接失效或网络不可用时显示占位图。缓存和账号信息不随 Git 分发。资源清单在 server/src/direction.json，不自动同步在线目录。

## 维护

修改代码后执行 `npm run build` 和 `node --test server/media-reuse.test.mjs server/test-cloud.mjs server/higgsfield-params.test.mjs`。用 `git status` 检查文件，按文件添加并提交，再执行 `git push origin main`。其他用户运行更新脚本即可获取。

基于 Qiyu Studio 修改，保留原 MIT 许可及版权声明，见 [LICENSE](LICENSE)。第三方服务、依赖和素材各自适用其授权条款。

## 可选参考图库

Windows x64 用户打开素材广场的参考图库，点击「从 GitHub 下载安装」。约 1.1 GB，预留 3 GB 磁盘空间。直接从 [弃淤原版发布页](https://github.com/qiyu2040-glitch/qiyu-studio/releases/tag/v2.1.0) 下载，校验后安装到 assets/gallery。中断后点击重试可续传。图库不随 Git 分发。

## 创作助手（可选）

在故事板的「助手设置」中选择一种对话工具，或双击项目根目录的 `assistant.cmd`。首次安装时按提示输入 y。完成登录后回到画布点击「测试对话」，再从发送按钮旁选择助手。测试不会切换助手。助手设置可指定命令行模型 ID，留空使用默认模型。测试只发送一条固定消息，使用对应服务的对话额度。

- Codex 可使用 ChatGPT 账号。已安装桌面版时会尝试直接检测。
- WorkBuddy 使用腾讯独立 CodeBuddy Code CLI。安装后，在「助手设置」里选择「微信登录」或「国际站登录」，在腾讯页面完成授权。沿用旧共享配置的用户也可在这里切换到画布独立登录。
- TRAE CLI 尝试复用 TRAE 桌面登录。账号必须有 CLI 权限。官方安装程序如有变化，请按 [TRAE 指南](https://docs.trae.cn/cli_get-started-with-trae-cli) 安装。
- 没有 CLI 时可选「手动对话」，发送后把剪贴板文字粘到外部助手，图片另附，再粘回回复。

实际对话会把请求、部分对话历史、已启用的技能和所选上下文交给选中的服务。开启画布感知会包含画布摘要。Codex 和 TRAE 可附加最多四张已引用的本地图片。每位用户自行登录，勿分享用户配置或 runtime 目录。

#### WorkBuddy 授权与续期

独立登录由腾讯 CLI 管理，保存在当前 Windows 用户的 `%USERPROFILE%\.hig-canvas\codebuddy` 目录。不要分享此目录。画布不复制桌面端的凭据，也不会用定时对话保活。登录时只需完成一次浏览器确认，超时或取消会保留上一次配置。

相同账号、模型和思考强度的请求复用腾讯 ACP 进程，每次请求创建独立会话。关闭画布服务会结束进程，再次启动时 CLI 会尝试恢复本机授权。腾讯拒绝授权时，请在助手设置中重新授权。网络或模型错误可以先重试，无需反复扫码。「授权已保存」只表示登录完成，「上次验证通过」表示对应模型在显示的时间成功回复过。

### Windows 浏览器书签启动

完成安装后，双击「启用书签启动.cmd」，然后正常启动一次画布。在常用浏览器访问 http://127.0.0.1:3196/ 并按 Ctrl+D 收藏。以后关闭服务再访问这个书签，点击「启动画布」，允许浏览器打开本机程序。当前标签会在连接成功后自动进入画布。服务已开启时直接进入。

仅当前 Windows 用户注册 higcanvas 协议，命令固定指向此目录，不接受网页传入的参数。仅在信任的画布启动页允许唤起。启动后可双击「关闭画布服务.cmd」安全退出。换目录后重新启用，取消关联可在项目目录运行 `node bookmark.cjs --remove`。清理浏览器站点数据或更换浏览器后需重新正常访问一次。隐私模式、强制刷新或禁用 Service Worker 可能跳过启动页。

在「系统设置 → 保存与目录」中可开启「闲置 6 小时后关闭画布服务」，默认关闭，按本机安装目录保存。最后一个标签关闭后重新计时 6 小时。打开的标签必须全部确认空闲且保存成功，后台生成和助手对话、启用 MCP 编辑、等待中的保存都会阻止退出。休眠后可在原标签页点击启动画布，或使用启动脚本。更新后请刷新所有旧版标签页。
