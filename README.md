# Momoria

Momoria 是一款《无限暖暖》本地相册管理工具，用于浏览、整理和备份游戏照片。

项目仍在开发中，目前仅提供基础功能，后续将逐步完善。

[下载安装包](https://github.com/MisakaTAT/Momoria/releases)

## 主要功能

- 自动识别游戏目录，支持切换多个账号的相册
- 支持网格、瀑布流和全屏浏览
- 查看拍摄参数、直方图和穿搭信息
- 支持批量导出、备份、恢复和回收站
- 在「设置 → 更新」手动检查和安装更新

## 隐私与安全

相册功能可离线使用，照片和账号数据仅保存在本机。手动检查和安装更新时，应用会访问 GitHub Releases 或其镜像。应用不修改游戏程序。

## 从源码构建（开发者）

需要 Node.js 20 或更高版本、pnpm 和 Rust。

```bash
# 安装前端依赖
pnpm install

# 启动开发模式
pnpm tauri dev

# 代码格式化、检查与测试
pnpm fmt
pnpm lint
pnpm typecheck
pnpm test
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# 构建签名安装包（需配置 TAURI_SIGNING_PRIVATE_KEY）
pnpm tauri build
```

## 免责声明

Momoria 是独立开发和维护的第三方开源相册工具。

本项目读取的游戏数据仅限于用户设备中已有的照片及相关缓存文件。相册浏览、拍摄参数解析、文件整理和备份均在用户设备上完成。

《无限暖暖》及其相关商标、角色形象、美术素材和其他游戏内容的相关权利归各自权利人所有。本项目的开源许可证适用于依据该许可证发布的项目代码。使用或传播导出的照片及其中包含的游戏内容，应遵守适用法律和相关授权条款。

## 开源协议

本项目基于 [GNU Affero General Public License v3.0 (AGPL-3.0)](LICENSE) 开源。
