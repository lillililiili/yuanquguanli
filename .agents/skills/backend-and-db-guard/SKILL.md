---
name: backend-and-db-guard
description: 写或改后端接口、事务、权限、统计、导出、推送、数据库脚本前读。
---

# 后端怎么写、怎么查（backend-and-db-guard）

代码在 `server/src/main/java/com/hengyuan/park/`。样板是 `m01system/Department*`，公共件在 `common/`。

## 1. 每个接口都要有

| 要做什么 | 用什么 |
| :--- | :--- |
| 权限 | `@RequirePermission`、`@LoginOnly` 或 `@PublicApi`，三选一，漏写启动就报错 |
| 只能看自己的 | `CurrentUser.ownerFilter()` 查列表，`canSeeOwnedBy()` 查单条 |
| 分页 | `PageQuery` → `PageResult` |
| 报错 | 抛 `BizException`，中文写“怎么了、怎么办” |
| 会被重试的新增 | `@Idempotent` |
| 谁做了什么 | `@LogAction`，对象用 `LogTarget.set` |
| 状态中文 | 枚举实现 `TextEnum`，接口自动带 `xxxText` |
| 导出 | `ExcelExporter.write`，和列表用同一个查询 |
| 附件 | `FileService.bind`，本模块实现 `BizFileAccess` 判断谁能下载 |
| 推送 | `AfterCommit.run` 里调 `PushHub.publish`，写清谁能看 |

## 2. 权限六处都要查

列表、详情、统计、导出、附件、推送用同一个数据范围。停用账号和改权限后，旧连接立刻断开（`SessionRevoked`）。

## 3. 事务

- 事务里只做数据库的事。调外部接口、发消息、传文件放到提交之后。
- 事件、工单这类多人改的单据带 `version`，不对就返回 `40901`。
- 状态怎么变只写在归属模块的服务里，不对就返回 `40902`。

## 4. 表

- 跨模块查人、查设备、报告警、下指令，用 `common/contract/` 里的接口，说明见 `docs/05` 第四节。
- 写别人的表会直接报错，归属在 `table-owners.properties`。要改，调归属模块的服务；要查，用只读视图 `v_*`。
- 旧脚本不许改。新脚本叫 `V年月日时分__m04_说明.sql`，时间用现在的。
- 删后能重建的编号，唯一索引加 `WHERE deleted_at IS NULL`。
- 旧单据存当时的楼栋、人名、阈值，不去关联现在的。

## 5. 采集数据

- 采集时间和收到时间分两列。补传的旧数据只进历史，不改在线状态。
- 没采到存 `null` 和原因，不补 0。先比阈值，再四舍五入。
- 列表和统计查小时表、日表，不扫明细。

## 6. 测试

继承 `ApiTestBase`，照 `ApiTest` 写，起真的数据库，只清自己模块的表。至少测：正常、没权限、看别人的单条、连发两次、状态不对。`./mvnw verify` 通过才算完。
