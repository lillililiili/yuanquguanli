---
name: ui-delivery-check
description: 写或改页面、弹窗、筛选栏、图表、导出前读，交付前逐项过一遍。
---

# 页面怎么写、怎么查（ui-delivery-check）

## 1. 先用现成的

都在 `src/components/base.jsx`，样板是 `src/pages/system/departments.tab.jsx`。

| 要做什么 | 用什么 |
| :--- | :--- |
| 列表、翻页、查询条件 | `useList` + `DataTable`，条件自动记在地址里 |
| 筛选栏、搜索框 | `FilterBar`、`KeywordBox` |
| 填表、提交 | `Field` + `useSubmit`，自带防连点和错误提示 |
| 新增、派单、下发 | 加 `newKeeper()` 防重复编号 |
| 只看不改的详情 | `DetailModal`，宽 900，底部只有“关闭” |
| 删除等不能反悔的操作 | `Confirm`，写清后果 |
| 状态 | `StatusTag`，中文用接口给的 `xxxText` |
| 时间、数字、长编号 | `dateTime`、`num`、`CopyId` |
| 实时数据 | `subscribe` 收推送；只能定时取的用 `usePolling`，切到后台自动停 |
| 加载、空、报错、无权限 | `Loading`、`Empty`、`ErrorBox`、`NoPermission` |

正式页面不许引用 `src/store.js`、`src/data/`、`components/common.jsx`。假页面里能留用的组件，复制到自己的页面目录，去掉假数据再用。

## 2. 文案

- 只写数字和要做的事。同一件事一页只说一次。
- 例：删掉“系统已将超时单纳入统计，当前分母为 20 单，待处理 3 单”，只留 `3 单超时` 和 `去处理`。
- 弹窗正文不重复标题。报错写“怎么了、怎么办”。
- 不出现英文状态码、`undefined`、`NaN`、UTC 时间、数字 id。

## 3. 样子

- 和 `docs/ui/` 对应的图并排看。布局、配色不动，`docs/02` 第一节说删的才删。
- 筛选栏里的框和按钮都是 34 高，宽度按内容定，不拉满。
- 1366×768 下不横向滚动，按钮不被挡。

## 4. 行为

- 保存、修改、删除后刷新再看一次。
- 查询和重置留在当前页签；从详情回来，条件和页码还在。
- 列表总数、统计卡、导出行数用同一组条件，三个数一样。造 25 条以上，带负数和空值。
- 导出的文件真打开看：中文正常，负数能求和，空值是空的。

## 5. 交付前

`npm test`、`npm run build`、`npm run e2e`、`npm run check` 都通过。`e2e/checks.js` 里的 `watch` 和 `checkPage` 每个新页面都要用：它们查控制台报错、撑破、裂图和套话。
