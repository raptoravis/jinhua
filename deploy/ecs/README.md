# 阿里云 ECS 测试服

发布包附带可选的主备进程和维护工具。当前脚本只启用单实例 `jinhua.service`，不改变公网入口、复制配置或原有备份计划。使用独立目录和专用密钥的部署、故障演练与恢复流程见[主备手册](../../packages/ha/README.md)。

[测试入口](https://peifeng.ccwu.cc/)与 chaying 共用 ECS，独立服务名、端口、运行目录和 SQLite 数据库。DNS 为直连 A 记录，关闭 Cloudflare 代理。Nginx 将 HTTP 重定向到 HTTPS，保留证书续期路径。

| 资源 | 位置 |
| --- | --- |
| 测试站点 | `peifeng.ccwu.cc` |
| 应用进程 | systemd 的 `jinhua.service`，监听 `127.0.0.1:27754` |
| 服务用户和状态 | `jinhua`，`/var/lib/jinhua/campaigns.sqlite` |
| 应用与运行时 | `/opt/jinhua/releases/<版本>`、`/opt/jinhua/current`、`/opt/jinhua/bin/node` |
| 环境变量 | `/etc/jinhua/app.env`，保留原有文件，禁止在仓库中写入真实密钥 |
| 发布前备份 | `/var/backups/jinhua/<版本>/`，含上线前已有的数据库快照、Nginx 与服务配置 |
| 健康检查 | [HTTPS 探针](https://peifeng.ccwu.cc/api/health)，任一房间因错误停表时返回 503 |

## 常规发布

在仓库根目录运行 PowerShell。沿用 chaying 已配置的 SSH 身份与已核验主机指纹。脚本只打包运行代码、前端资源、服务单元和站点模板，排除本机存档、测试账号、模型、环境文件和开发依赖。

```powershell
pnpm install --frozen-lockfile
pnpm check
pnpm test
./deploy/ecs/deploy.ps1
```

初始化时才需要 `-Bootstrap`，仅在 DNS 已指向当前 ECS 且需要首次签发时使用 `-FirstCertificate`。引导脚本安装专用 Node 运行时并核对校验值。签发使用独立 webroot 与现有 Certbot 账户。现有站点无需重复初始化。不要把 DNS 令牌写入 ECS。

## 检查与回滚

```sh
systemctl status jinhua --no-pager
journalctl -u jinhua -n 60 --no-pager
curl -fsS https://peifeng.ccwu.cc/api/health
nginx -t
systemctl status certbot.timer --no-pager
systemctl status jinhua-backup.timer --no-pager
systemctl start jinhua-backup.service
journalctl -u jinhua-backup -n 10 --no-pager
```

发布脚本在切换前备份，校验 Nginx 配置和新版代码，切换软链接，重启本项目，再核对内部和 HTTPS 两条路径。失败时恢复旧软链接和本项目的配置，不覆盖正在使用的世界数据库。需要手动恢复时，先停本项目服务并另存当前数据库及其日志文件，核对目标快照和版本后再恢复。发布前备份不能替代独立异地备份。

## 可选配置

实时连接通过 `/api/live` 从同一域名升级，随发布包附带锁定版本的 `ws` 运行文件与许可证。每次升级需要新的一次性票据，失联后回到经授权的 HTTP 快照。

服务器当地时间每日 03:20 启动备份，附加不超过五分钟的随机延迟。在线复制 SQLite 数据库后先核对完整性及外键，再在临时副本里启动游戏内核，所有世界各走一步。通过才替换 `/var/backups/jinhua/daily/day-1.sqlite` 至 `day-7.sqlite` 中对应星期的备份。七份轮转文件与发布前快照分开。验证不会改写玩家存档，备份与当前实例共用主机。恢复码校验值也随数据库一起保存，恢复旧副本后要重新核查账号会话。

- `JINHUA_PAUSED` 可填以逗号分隔的世界编号。维护或验收结束时可将指定世界临时设为只读，保留存档和账号，移除配置并重新启动后继续推演。

- `JINHUA_INVITE` 限制新账号注册，未设置时开放注册。账号与席位归属通过数据库关联，客户端不持有服务器端持久席位凭证。
- `LLM_BASE_URL`、`LLM_MODEL`、`LLM_API_KEY` 只在明确配置本服模型时使用。远程端点需要 HTTPS。未配置时仍可使用中文规则或单次个人密钥。百炼入口依照[阿里云百炼兼容接口](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope)按业务空间定位。单次密钥不回退到服务器密钥。测试服不复用其他项目的模型账号。
- 每个数据目录仅运行一个时钟进程，不能通过增加同库实例实现水平扩容。标准服每步 4 分钟，演武服每步 2 秒。服务停止期间不推演，重新启动后从最后已提交位置继续。
