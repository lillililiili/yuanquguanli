# 数智园区管控平台

把恒源园区的楼宇自控、安防、消防、停车、能耗、供配电接到一个平台。规矩和目录见 `AGENTS.md`，进度见 `docs/03_页面开发与三级验收进度表.md`。

## 在电脑上运行

先装 Node.js 22 或 24、JDK 21、Docker Desktop，再依次运行：

```
docker compose -f deploy/compose.yml up -d
cd server
./mvnw spring-boot:run
```

另开一个窗口，在项目目录运行 `npm ci` 和 `npm run dev`，Windows 也可以双击 `启动前端.cmd`。Windows 的 PowerShell 里把 `./mvnw` 换成 `.\mvnw.cmd`，`npm` 换成 `npm.cmd`。

打开 [http://127.0.0.1:4173](http://127.0.0.1:4173)，账号 `admin`，初始密码在 `local-admin-password.txt`，后端第一次启动时生成。第一次登录要改密码。调度、运维、安保等开发账号见 `docs/05` 最后一节。

没有真设备，用模拟器送数。再开一个窗口运行 `npm run simulator -- --history=24`，先补 24 小时的读数，再一直送。

## 做到哪一步

- 页面都接好了后端，点保存就进数据库。
- 设备读数来自模拟器。真设备、摄像头视频、算法和对话模型还没接，页面上显示“暂无数据”“视频未接入”。
- 要等谁给什么，见 `docs/01` 第二节。给厂家和算法组看的说明是 `docs/07`。
- 演示版停在提交 `4811639`，用 `git checkout 4811639` 取出，运行方法看那个版本的 README。

## 检查

- `npm test`、`npm run build`：前端测试和打包
- `npm run e2e`：真浏览器走一遍，要先起依赖服务。第一次先运行 `npx playwright install chromium`
- `npm run check`：查旧迁移脚本、密钥、套话和没人用的文件，Windows 可以双击 `提交前检查.cmd`
- 在 `server/` 下 `./mvnw verify`：后端测试和打包

正式环境要设的变量见 `server/src/main/resources/application.yml`。

## 两张园区图

都不是本园区，等 `docs/01` 的 Q18 给了航拍图再换。

| 图 | 用在哪里 | 来源 | 换图时改 |
| :--- | :--- | :--- | :--- |
| `src/assets/aerial.jpg` | 登录、综合态势、数字孪生 | [国电南瑞 2025 年 ESG 报告](https://pdf.dfcfw.com/pdf/H2_AN202604291821752995_1.pdf?t=1779030215480#page=54)第 104～105 页 | `src/components/parkImage.js`，里面写了还要改哪几处 |
| `src/assets/grid-campus.jpg` | 园区大屏 | 为本项目生成的示意图 | `src/pages/screen/sites.js` |
