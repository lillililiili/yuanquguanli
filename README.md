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

打开 [http://127.0.0.1:4173](http://127.0.0.1:4173)，账号 `admin`，初始密码在 `local-admin-password.txt`，后端第一次启动时生成。第一次登录要改密码。

## 哪些是真的

- 接好后端的：登录、修改密码、部门（右上角齿轮）。
- 页面顶部写着“还是假数据”的就是还没接，只在本机开发时能打开，打包时不带。
- 完整的演示版停在提交 `4811639`，用 `git checkout 4811639` 取出，运行方法看那个版本的 README。

## 检查

- `npm test`、`npm run build`：前端测试和打包
- `npm run e2e`：真浏览器走一遍，要先起依赖服务。第一次先运行 `npx playwright install chromium`
- `npm run check`：查旧迁移脚本、密钥、套话和假数据，Windows 可以双击 `提交前检查.cmd`
- 在 `server/` 下 `./mvnw verify`：后端测试和打包

正式环境要设的变量见 `server/src/main/resources/application.yml`。

## 影像资料

- 航拍取自[国电南瑞 2025 年 ESG 报告](https://pdf.dfcfw.com/pdf/H2_AN202604291821752995_1.pdf?t=1779030215480#page=54)第 104–105 页。登录画面和地图限定在生产办公区取景，原照片完整保留。光伏车棚点位可打开能源管理。地图点位见 `src/components/IsoCampus.jsx`。楼栋轮廓、引线和缩放见 `src/components/BuildingFocus.jsx`。
- 智慧安防展示 5 段中国大陆固定视角视频与 4 张电力巡检照片。视频裁切、稳定、去音轨，按每秒 15 帧用 [YOLOX-S](https://github.com/Megvii-BaseDetection/YOLOX/blob/main/demo/ONNXRuntime/README.md) 离线检测。框随画面时间同步，未做身份识别。照片按原图人工核对并叠加设备标注。放大后可切换框、调整局部视野及保存抓拍。来自不同场地的参考影像与系统业务记录中的人车无关。
- 视频依照 [Pexels 许可](https://www.pexels.com/license/) 使用。上海主干道和人行通道取自 [victor lee](https://www.pexels.com/video/shanghai-cars-street-with-trees-15753545/)，深圳车公庙停车场和路口取自 [Allen Ling](https://www.pexels.com/video/shenzhen-chegongmiao-in-heavy-rain-18119259/)，深圳车行通道取自 [深 劉](https://www.pexels.com/video/vehicles-passing-by-5127938/)。
- 内蒙古固阳风场变电站的直流屏和三相电流表实拍出自 [Ziyuan Zhang、Zexi Hua、Yongchuan Tang、Yunjia Zhang、Weijun Lu、Congfei Dai，2021，图 6、7](https://doi.org/10.3390/act10080170)。两张国内变电站主变实拍出自 [Ziquan Liu、Huifang Wang，2018，图 A1](https://doi.org/10.3390/en11123496)。四张照片均按 [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) 许可展示，页面叠加可关闭的文字与标注框。
