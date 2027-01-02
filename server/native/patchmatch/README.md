# 智能消除

此目录提供 Windows x64、Apple 芯片和 Intel Mac 的原生程序。Node 服务通过管道传递局部图片，无需安装 Python 或编译器。源文件 erase.c 与三套程序共用同一份输入输出约定。在仓库根目录用 `node --test server/smart-erase.test.mjs` 验证架构、本机启动与输出。

## 原生库

原样提取自 [PyPatchMatch 2.2.0](https://pypi.org/project/PyPatchMatch/2.2.0/#files) 的 py3-none 发行包。许可及内含依赖声明见 licenses。下列 SHA-256 对应解压后的原生库。

| 发行平台 | 文件 | SHA-256 |
| --- | --- | --- |
| win_amd64 | patchmatch.dll | aeb73c406f2899e8b69167ded801a88ec3274594fb0ccf1f2c1f0a0b2cd70611 |
| macosx_11_0_arm64 | darwin-arm64/libpatchmatch.dylib | 5a83eb21fa5cecaa098417e7dabbf0f29336ccb847cd31852dd93ad8da927a1d |
| macosx_11_0_x86_64 | darwin-x64/libpatchmatch.dylib | a5ead1157cfda107f4c1b30c3701eabe6580b22a0a67a533794ce36e475bcf49 |

## 重新编译辅助程序

开发时在本目录使用 Zig 0.14.1。Windows 的导入库仅在构建时使用。macOS 辅助程序从可执行文件所在目录加载对应 dylib，发布时保留执行权限。

```sh
zig dlltool -m i386:x86-64 -d patchmatch.def -l patchmatch.lib
zig cc -target x86_64-windows-gnu -std=c11 -Wall -Wextra -Os -s erase.c patchmatch.lib -o Erase.exe
zig cc -target aarch64-macos.11.0 -std=c11 -Wall -Wextra -Os -s erase.c -Ldarwin-arm64 -lpatchmatch '-Wl,-rpath,@executable_path' -o darwin-arm64/erase
zig cc -target x86_64-macos.11.0 -std=c11 -Wall -Wextra -Os -s erase.c -Ldarwin-x64 -lpatchmatch '-Wl,-rpath,@executable_path' -o darwin-x64/erase
```
