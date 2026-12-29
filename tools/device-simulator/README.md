# 设备模拟器

扮演所有网关：每分钟给登记过的测点发数，收指令，回执。只用于开发和测试，数字都是算出来的，不是现场数据。

## 启动

先起依赖服务和后端，再在根目录运行：

- `npm run simulator`：只发实时数据
- `npm run simulator -- --history=24`：先补发过去 24 小时，曲线有内容可看
- `npm run simulator -- --models`：再扮演算法服务，默认不开。每 10 分钟报一次往后 24 小时的负荷预测和离园预测，照前一天同时刻的数算；预测超过负荷上限，再报一个削峰方案，一天最多一个。同时给重点设备打健康度，有读数超出正常范围的打 60 分
  - 模拟的负荷最高约 780 kW，上限是 900 kW，平时不会超。要看方案，先在“能源参数”里把上限调低
  - 过去一天没有过闸记录，就不报离园预测

## 造异常

控制口是 `http://127.0.0.1:8090`。GET 看当前状态，POST 改：

| 地址 | 内容 | 效果 |
| :--- | :--- | :--- |
| `/set` | `{"address":"P1-TR2.oil_temp_c","value":96}` | 固定成这个值；`value` 写 `null` 是测不到；不写 `value` 是恢复 |
| `/device` | `{"pointCode":"B1-F1-AC1","offline":true}` | 这台设备不再上报，约 3 分钟后显示离线 |
| `/gateway` | `{"code":"GW-BA","online":false}` | 网关断网，约 3 分钟后下面的设备显示未知；改回 `true` 会补传 |
| `/acks` | `{"mode":"fail"}` | 指令被拒绝；`silent` 是不回应；`ok` 是恢复 |
| `/passage` | `{"gateCode":"…","direction":"IN","subjectType":"PERSON","method":"CARD","result":"PASSED","personNo":"…"}` | 过一次闸 |
| `/recognition` | `{"cameraChannelNo":"B1-F1-CAM1","algorithmCode":"PERIMETER","resultCode":"INTRUSION","confidencePct":92}` | 识别到一次 |
| `/set` | `{"address":"PERI-01.ALARM","value":1}` | 周界报警，写 0 恢复；`PERI-01.ARMED` 写 0 是撤防 |
| `/tick` | 不用填 | 马上发一轮 |
| `/forecast` | 不用填 | 马上报一次预测，不用开 `--models` |
| `/diagnose` | 不用填 | 马上给重点设备打一次健康度，不用开 `--models` |

测点地址是“点位编号.测点代码”，清单在 `server/src/main/resources/db/devdata/R__m03_gateways_points.sql`。

`cameraChannelNo` 是摄像机的点位编号，算法和结果的码见 `docs/02` 的 M08。命令行启动时，每半分钟识别到一次人员或车辆。识别结果都带同一张画出来的图 `snapshot.jpg`，图上写着“模拟画面”；不想带图，`snapshot` 写 `null`。

## 人和车怎么过闸

命令行启动时，登记过的人和车每天按点过闸：八成的人 7:30～9:30 来，17:00～19:30 走，中间有人出去一趟；休息日只来一成半。有车的人开车来，车停到空车位上。

今天的从零点补起，`--history=24` 再往前补 24 小时。每条记录的编号是固定的，重启后重发不会多记。

## 数字之间的关系

- 7 路出线之和 = 两个计量柜 + 光伏 + 储能。储能正数是放电，负数是充电。
- 园区总表的增量 = 园区负荷。电表只增不减，重启也不会变小。
- 给空调、照明下指令会改它自己的读数，不会改电表。

在真浏览器测试里可以直接用：`import { startSimulator } from '../tools/device-simulator/index.mjs'`。
