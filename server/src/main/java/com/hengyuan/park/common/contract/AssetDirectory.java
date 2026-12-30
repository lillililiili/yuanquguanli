package com.hengyuan.park.common.contract;

import java.math.BigDecimal;
import java.util.List;

/** 查设备和位置。M02 提供。建单据时用它取名称存一份，以后不跟着改。 */
public interface AssetDirectory {
  record Place(Long buildingId, String buildingName, Long floorId, String floorName, Long roomId, String roomName) {
    /** 不在楼里的地方，例：停车场。只有名称，没有楼栋编号。 */
    public static Place outdoor(String name) {
      return new Place(null, name, null, null, null, null);
    }
  }

  record DeviceBrief(Long id, String assetNo, String pointCode, String name, String category, boolean controllable,
      Place place) {}

  /** mapX、mapY 是在园区图上的位置，占图宽、图高的百分比，没标过为 null。 */
  record BuildingBrief(Long id, String code, String name, String usageType, BigDecimal mapX, BigDecimal mapY) {}

  /** 查不到返回 null。删掉的设备也能查到。 */
  DeviceBrief device(long id);

  /** 楼层、房间可以不填。对不上返回 null，例如房间不在这一层。 */
  Place place(long buildingId, Long floorId, Long roomId);

  /** 全部楼栋，不含删掉的。 */
  List<BuildingBrief> buildings();

  record FloorBrief(Long id, Long buildingId, String buildingCode, int floorNo, String name) {}

  /** 全部楼层，不含删掉的。 */
  List<FloorBrief> floors();

  /** 按点位编号找设备，没有点位编号的按资产编号。查不到返回 null。 */
  Long deviceId(String code);
}
